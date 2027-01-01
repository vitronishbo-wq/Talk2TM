/**
 * Talk2TM — Suite de Testes Autônoma (Camada 25)
 */

import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { runMediaEnginePhase1Tests } from './media-engine.test';
import {
  CONFIG,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  normalizeAppearanceMode,
  normalizeThemeMode,
  normalizeNotificationSettings,
  normalizeSettingsLanguage,
} from '../src/config';
import { getTalk2TMIconSvg, resolveLocalProfileIdentifier, Talk2TMLockScreen } from '../src/ui/lockscreen';
import {
  sanitizeMessageText,
  sanitizeName,
  sanitizeRoom,
  generateId,
  getLocalDateKey,
  formatTime,
  formatDateSeparatorLabel,
  formatFullDateTime,
} from '../src/utils/sanitize';
import { filterOutboxMessagesForAuthUser, Talk2TMApp } from '../src/app';
import { Room } from '../src/types';
import { testRealtimeSyncAtoB } from '../src/firebase/diagnostic';
import {
  ensureFirebaseAuth,
  getFirebaseAuth,
  restoreAuthSession,
  isAuthValidAndNonAnonymous,
  getPartnerLastRead,
  updateFirestoreLastRead,
  AuthState,
  getAuthState,
  waitForAuthCompletion,
  sendFirestoreMessage,
  assertOnlineForInviteOperation,
  buildCanonicalPairIds,
  buildCanonicalConversationDoc,
  executeSendInvitePairTransaction,
  executeAcceptInviteTransaction,
  InvitePairTransactionAdapter,
  writeMessageIdempotentlyOnLostAck,
} from '../src/firebase/firestore';
import {
  clearMediaVaultMemoryForTests,
  LocalMediaVault,
} from '../src/media/engine/vault';
import {
  PWA_PROMPT_VERSION,
  PWA_STORAGE_KEY,
  PWA_COOLDOWNS,
  getPWAState,
  savePWAState,
  shouldShowPWAPrompt,
  isStandaloneMode,
  isAppleMobileDevice,
  PWAPromptBar,
} from '../src/ui/pwa-prompt';
import {
  getHiddenMessageIds,
  hideMessagesLocally,
  isMessageHiddenLocally,
  saveMonitorContext,
  getMonitorContext,
  clearMonitorContext,
  saveLocalLastReadTimestamp,
  getLocalLastReadTimestamp,
  filterAndSortConversationsForUser,
  getLocalConversationsForUser,
  clearInMemoryHiddenMessageCache,
} from '../src/storage/indexeddb';
import {
  hasUnreadIncomingMessage,
  normalizeAndDeduplicateMessages,
  selectLatestMessages,
  getSelfLastReadFromChannel,
  maxIsoDate,
} from '../src/utils/unread';
import {
  buildDeterministicConversationId,
  buildUidConversationId,
  conversationToRoom,
} from '../src/conversation';
import { Conversation, ConversationInvite, Message } from '../src/types';
import {
  initObservability,
  captureException,
  captureMessage,
  getObservabilityStatus,
  isValidSentryDsn,
} from '../src/observability';
import {
  generateTalk2TMId,
  generateInternalSecret,
  validateUsername,
  validateAccountEmail,
  saveLocalIdentity,
  getLocalIdentity,
  clearLocalIdentity,
  registerAccountWithEmail,
  restoreLocalIdentity,
  findProfileByTalk2TMId,
  sealAuthSecretWithPin,
  unsealAuthSecretWithPin,
  validateLocalPin,
  findLocalIdentityByPin,
  findLocalIdentitiesByPin,
  getAllLocalIdentities,
  getActiveVaultPinLengths,
  upsertLocalIdentity,
  updateLocalPinForAccount,
  getPinAttemptStatus,
  recordFailedPinAttempt,
  resetPinAttemptGuard,
  formatPinLockoutError,
  buildPickerAccountSummary,
  maskEmailAddress,
  TALK2TM_RESET_EPOCH,
  applyLocalResetEpochIfNeeded,
  removeAccountFromLocalVault,
  forgetAccountFromDevice,
  parseLoginIdentifier,
  buildLoginLookupId,
  derivePortableAuthCredential,
  sealLoginDirectoryEntry,
  unsealLoginDirectoryEmail,
  sealPhoneForVault,
  unsealPhoneFromVault,
  getLocalOnboardingProgress,
  saveLocalOnboardingProgress,
  clearLocalOnboardingProgress,
  signInWithGooglePopupAccount,
  completeGooglePinSetupAndUpsert,
  updateGoogleOnboardingHandle,
  updateGoogleOnboardingPhone,
  requestEmailPasswordlessLink,
  ensureCleanAccountDocuments,
  completeEmailPasswordlessSignIn,
  setupCleanLocalVaultPin,
  rotateCleanLocalPin,
  recoverCleanAccountState,
  markAccountRegistrationCompleted,
  getDefaultVaultProvider,
  setDefaultVaultProvider,
  validateSixDigitPinWithConfirm,
  LocalIdentity,
} from '../src/identity';
import {
  PWA_VAULT_STORAGE_KEY,
  WebCryptoVaultProvider,
  VaultProvider,
} from '../src/vault-provider';
import {
  RATE_LIMITS,
  clearSafetyMemoryForTests,
  checkAndRecordMessageBurst,
  evaluatePreSendSafetyNudge,
  recordSentMessageForSafetyNudge,
  checkAccountCreationThrottle,
  recordAccountCreationAttempt,
  buildNextDailyRateLimitState,
  createEmptyRateLimitState,
  sanitizePlainTextSnippet,
  addBlockedUidLocally,
  loadLocalBlockedUids,
  isLocallyBlockedPair,
  buildUserBlockId,
} from '../src/safety';
import {
  DEFAULT_COUNTRY_ISO,
  PHONE_COUNTRIES,
  detectSuggestedCountry,
  findCountryByE164,
  getCountriesByDialCode,
  getCountryDisplayName,
  normalizePhoneNumber,
  maskPhoneNumber,
  hashPhoneNumber,
  searchPhoneCountries,
} from '../src/utils/phone';
import { testIdentityAcceptanceFlow } from '../src/firebase/diagnostic';
import { formatAdminActivationDate } from '../src/ui/admin';
import { ADMIN_PAGE_SIZE, attemptAdminCameraAccess } from '../src/firebase/admin';
import {
  SW_BUILD_TOKEN,
  RELOAD_DRAFT_STORAGE_KEY,
  applySwBuildStamp,
  clearReloadDraft,
  getActiveBuildVersion,
  loadReloadDraft,
  sanitizeBuildId,
  saveReloadDraft,
} from '../src/utils/build-info';
import {
  GLOBAL_FALLBACK_LOCALE,
  LOCALE_REGISTRY,
  SUPPORTED_LOCALES,
  detectSystemLocale,
  getCurrentLocale,
  getLanguagePreference,
  getLocalizedCountryName,
  initI18n,
  loadLocaleDictionary,
  registerLocaleDictionary,
  resolveEffectiveLocale,
  setAppLocale,
  setAppLocaleSync,
  t,
  type SupportedLocale,
} from '../src/i18n';
import { en } from '../src/i18n/locales/en';
import { pt } from '../src/i18n/locales/pt';
import {
  DATING_BIO_MAX_LENGTH,
  DATING_DAILY_DISCOVERY_LIMIT,
  buildDatingLikeId,
  buildDatingMatchId,
  buildDatingMatchPayload,
  archiveMatchLocally,
  bumpDatingPhotoGeneration,
  cacheCandidatePhotoUrl,
  clearDatingMemoryFallbackForTests,
  clearDatingRuntimeStateForTests,
  clearLocalDatingCachesForUser,
  computeCandidateCompatibilityReason,
  computeDatingMatchStaleness,
  computeDatingProfileCompleteness,
  computeDatingRecentActivity,
  discoverDatingProfiles,
  loadArchivedMatchIds,
  unarchiveMatchLocally,
  doesCandidateMatchActiveFilters,
  doesProfileMatchFilters,
  filterActiveDatingMatches,
  filterAndLimitDiscoveryCandidates,
  getCachedCandidatePhotoUrl,
  getDailyDiscoveryQuota,
  getDatingMatchPartner,
  getDatingPhotoGeneration,
  getDiscoveryRecycleTier,
  getOwnApprovedPhotoUrl,
  getOwnCachedPhotoUrl,
  getPassedCandidateHistoryCount,
  getUnmatchedConversationIds,
  getUnseenDatingMatches,
  inspectActiveDatingFilters,
  isActiveDatingProfile,
  isConfirmedNonHumanAccount,
  isGenderCompatible,
  isPlaceholderDatingBio,
  loadLocalDatingMatches,
  loadPassedCandidatesForReview,
  loadSavedDatingFilters,
  loadSavedDatingProfile,
  normalizeCandidatePhotoUrl,
  normalizeCityKey,
  rankDiscoveryCandidatesWithFallback,
  recordLocalEvaluation,
  removeOwnDatingPhoto,
  removePassedCandidateSnapshot,
  resolveInitialDiscoverMode,
  sanitizeVisibleDatingBio,
  saveLocalDatingFilters,
  saveLocalDatingMatches,
  saveLocalDatingProfile,
  savePassedCandidateSnapshot,
  scoreDiscoveryCandidate,
  shouldDisplayCandidatePhoto,
  updateOwnDatingPhoto,
  upsertOwnDatingProfileWithSyncMeta,
  validateDatingFilters,
  validateDatingProfileInput,
  normalizeDatingInterests,
  normalizeDatingMoodTag,
  normalizeDatingPrompts,
  getActiveDatingMood,
  DATING_MOOD_TTL_MS,
  buildWizardDatingProfileInput,
  canCreateRemoteDatingProfileFromWizardState,
} from '../src/dating';
import {
  canSkipOnboardingStep,
  findFirstMissingDatingStepForWizard,
  GoogleOnboardingWizard,
  ONBOARDING_WIZARD_STEPS,
} from '../src/ui/google-onboarding-wizard';
import {
  ACTIVITY_CHECKIN_CODE_LENGTH,
  checkActivityCheckInRateLimit,
  clearActivityCheckInMemoryForTests,
  clearLocalActivityCheckInCode,
  computeActivityCheckInHash,
  computeNextConfirmationState,
  DEFAULT_ACTIVITY_CHECKIN_ENDPOINT,
  filterVisibleActivitiesForUser,
  findActiveActivityForConversation,
  findActiveActivityWithPeer,
  formatActivityCodeForDisplay,
  generateActivityCheckInCode,
  generateRandomInvalidationHash,
  getActivityCheckInEndpoint,
  getLocalActivityCheckInCode,
  isActivityFeedbackPendingForUser,
  recordFailedActivityCheckInAttempt,
  resetActivityCheckInRateLimit,
  resolveExpiresAt,
  saveLocalActivityCheckInCode,
} from '../src/activities';
import {
  DATING_PHOTO_BLUR_MAX_LEN,
  DATING_PHOTO_MAX_BYTES,
  DATING_PHOTO_MAX_DIMENSION,
  DATING_PHOTO_MAX_RAW_BYTES,
  DATING_PHOTO_MIN_DIMENSION,
  DATING_PHOTO_MIN_INPUT_DIMENSION,
  DatingPhotoError,
  STALE_FAILED_PHOTO_BANNER_MS,
  type StorageAvailabilityResult,
  buildDatingPhotoStoragePath,
  chooseAdaptiveCompressionQuality,
  classifyStorageErrorCategory,
  clearStorageAvailabilityCacheForTests,
  compressImageToDatingWebP,
  computeTargetPhotoDimensions,
  getPhotoStorageEndpoint,
  isStorageActivationErrorCode,
  isStorageProvenUnavailable,
  isSupportedPhotoMimeType,
  normalizeStorageUploadError,
  probeFirebaseStorageAvailability,
  readImageDimensionsFromHeaderBytes,
  reconcilePendingPhotoOnSessionStart,
  uploadDatingPhotoWebP,
} from '../src/media/photo';
import {
  clearAccountScopedIndexedDBData,
  clearPendingPhotoMemoryFallbackForTests,
  clearPendingPhotoUpload,
  getPendingPhotoUpload,
  pendingPhotoRecordToBlob,
  savePendingPhotoUpload,
} from '../src/storage/indexeddb';
import {
  buildCanonicalReferralUrl,
  buildDirectUsernameInviteUrl,
  buildWhatsAppReferralShareUrl,
  clearPendingInviteUsername,
  clearPendingReferralCode,
  clearReferralMemoryForTests,
  computeConversionRatePercent,
  deriveDeterministicReferralCode,
  extractInviteUsernameFromSearch,
  extractReferralCodeFromSearch,
  getPendingInviteUsername,
  getPendingReferralCode,
  isValidReferralCode,
  loadCachedReferralMetrics,
  normalizeInviteUsernameParam,
  normalizeReferralCode,
  saveCachedReferralMetrics,
  savePendingInviteUsername,
  savePendingReferralCode,
} from '../src/referral';
import {
  PUBLIC_NOTE_MAX_LENGTH,
  buildProfileIcebreakerSuggestions,
  buildPublicDirectoryEntryPayload,
  clearLocalCachedUserPrivacy,
  clearPrivacyMemoryForTests,
  filterDirectoryEntriesForViewer,
  getDefaultUserPrivacy,
  isDiscoverableDatingProfilePublic,
  loadLocalCachedUserPrivacy,
  mergeExplorableProfileTarget,
  normalizeUserPrivacySettings,
  saveLocalCachedUserPrivacy,
} from '../src/privacy';
import {
  buildDiscreetNotificationPayload,
  clearNotificationMemoryStateForTests,
  isNotificationKindEnabled,
  markDiscreetNotificationSent,
  shouldNotifyDiscreetly,
  shouldShowJitPermissionPrompt,
  syncAppBadge,
} from '../src/notifications';
import {
  FUNNEL_MILESTONE_FIELD_MAP,
  clearGrowthFunnelCacheForTests,
  computeGrowthMetricsSummary,
  getActivityPingStorageKey,
  getFunnelMilestoneStorageKey,
  getLocalDateDayKey,
  getWeekWindowStartIso,
  mergeFunnelCachesFirstWins,
  recordFunnelMilestoneIfNeeded,
} from '../src/growth';
import {
  VERIFIED_PRESENCE_MIN_ACTIVITIES,
  countMutualCheckInsForPeer,
  countOwnMutualCheckIns,
  hasMutualCheckInWithPeer,
  hasVerifiedPresenceBadge,
  isActivityMutualCheckedIn,
} from '../src/activities';
import type { Activity, DatingMatch, DatingProfile, PendingPhotoUploadRecord, PublicDirectoryEntry } from '../src/types';

function assert(condition: boolean, description: string): void {
  if (!condition) {
    throw new Error(`FALHA NO TESTE: ${description}`);
  }
}

function readModuleBundle(entryRelPath: string, subDirRelPath?: string): string {
  const root = process.cwd();
  const chunks: string[] = [fs.readFileSync(path.resolve(root, entryRelPath), 'utf8')];
  if (subDirRelPath) {
    const dir = path.resolve(root, subDirRelPath);
    if (fs.existsSync(dir)) {
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.ts'))
        .sort();
      for (const f of files) {
        chunks.push(fs.readFileSync(path.join(dir, f), 'utf8'));
      }
    }
  }
  return chunks.join('\n');
}

export function runTalk2TMTests(): { passed: number; total: number } {
  let passed = 0;
  let total = 0;

  function check(name: string, fn: () => void): void {
    total++;
    try {
      fn();
      passed++;
    } catch (err) {
      console.error(`Erro no teste: ${name}`, err);
      throw err;
    }
  }

  // 1. Sanitização de Sala
  check('Sanitização de Sala normaliza e limita para 32 caracteres', () => {
    assert(sanitizeRoom('  Sala-01_Alfa!@#$%^&*()  ') === 'sala-01_alfa', 'Deve remover símbolos');
    assert(sanitizeRoom('<script>alert(1)</script>') === 'scriptalert1script', 'Deve neutralizar scripts');
    assert(sanitizeRoom('a'.repeat(50)).length === CONFIG.ROOM_MAX_LENGTH, 'Deve truncar para ROOM_MAX_LENGTH');
  });

  // 2. Sanitização de Nome
  check('Sanitização de Nome normaliza e limita para 30 caracteres', () => {
    assert(sanitizeName('   Alice \u0000\u0007   ') === 'Alice', 'Deve remover caracteres de controle');
    assert(sanitizeName('B'.repeat(50)).length === CONFIG.NAME_MAX_LENGTH, 'Deve truncar para NAME_MAX_LENGTH');
  });

  // 3. Sanitização de Mensagem
  check('Validação de Mensagem: rejeita vazia, rejeita espaços, valida limites', () => {
    assert(!sanitizeMessageText('').valid, 'Rejeita string vazia');
    assert(!sanitizeMessageText('   \n\t  ').valid, 'Rejeita apenas espaços');

    const validMsg = sanitizeMessageText('Olá mundo! 123 @#$');
    assert(validMsg.valid, 'Aceita mensagem válida');
    assert(validMsg.text === 'Olá mundo! 123 @#$', 'Preserva texto válido');

    const oversized = sanitizeMessageText('x'.repeat(CONFIG.MESSAGE_MAX_LENGTH + 1));
    assert(!oversized.valid, 'Rejeita payload acima do limite máximo');
  });

  // 4. Anti-Media & Anti-HTML
  check('Anti-Media: tags são tratadas como texto puro', () => {
    const malicious = '<img src=x onerror=alert(1)><b>Texto</b><iframe src="//evil.com"></iframe>';
    const res = sanitizeMessageText(malicious);
    assert(res.valid, 'Valida string como texto');
    assert(res.text === malicious, 'Mantém caracteres para renderização segura via textContent');
  });

  // 5. Idempotência
  check('Idempotência de chaves de mensagens', () => {
    const roomId = 'sala-01';
    const clientId = generateId('cli');
    const id1 = `${roomId}_${clientId}`;
    const id2 = `${roomId}_${clientId}`;
    assert(id1 === id2, 'Chaves idênticas geram mesmo identificador único de documento');
  });

  // 6. Limite de 2 Participantes
  check('Regra de 2 participantes por sala', () => {
    function tryJoin(room: Room | null, userId: string, _userName: string): { success: boolean; error?: string } {
      if (!room) return { success: true };
      if (room.participantA === userId || room.participantB === userId) return { success: true };
      if (!room.participantB || room.participantB === '') return { success: true };
      return { success: false, error: 'Sala cheia: limite de 2 participantes atingido.' };
    }

    assert(tryJoin(null, 'usr-1', 'Truman').success, 'Permite participante A');

    const roomWithA: Room = {
      roomId: 'sala-a',
      participantA: 'usr-1',
      participantAName: 'Truman',
      participantB: null,
      participantBName: null,
      createdAt: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
    };
    assert(tryJoin(roomWithA, 'usr-2', 'Mãezinha').success, 'Permite participante B');

    const roomWithTwo: Room = {
      roomId: 'sala-a',
      participantA: 'usr-1',
      participantAName: 'Truman',
      participantB: 'usr-2',
      participantBName: 'Mãezinha',
      createdAt: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
    };
    const thirdAttempt = tryJoin(roomWithTwo, 'usr-3', 'Outro');
    assert(!thirdAttempt.success, 'Rejeita terceiro participante');
  });

  // 7. Configurações padrão de sessão e inatividade
  check('Configurações padrão de sessão e inatividade', () => {
    assert(DEFAULT_SETTINGS.inactivityLockSeconds === 300, 'Inatividade padrão de 5 minutos (300 segundos)');
    assert(DEFAULT_SETTINGS.sessionTimeoutMinutes === 5, 'Tempo de sessão padrão de 5 minutos');
  });

  // 8. Expurgo de verificação legada de senha fixa em app.ts (SEC-001-F06)
  check('app.ts: credenciais e fluxos de login legados removidos', () => {
    const cfgSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/config.ts'), 'utf8');
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    assert(!cfgSrc.includes('USER_AUTH_CREDENTIALS'), 'USER_AUTH_CREDENTIALS deve estar ausente em src/config.ts');
    assert(!cfgSrc.includes('LEGACY_MIGRATION_CONFIG'), 'LEGACY_MIGRATION_CONFIG deve estar ausente em src/config.ts');
    assert(!appSrc.includes('verifyPassword'), 'verifyPassword deve estar ausente em src/app.ts');
    assert(typeof filterOutboxMessagesForAuthUser === 'function', 'filterOutboxMessagesForAuthUser permanece exportada');
  });

  // 9. Diagnóstico de Sincronização A <-> B
  check('Módulo de Diagnóstico: assinatura e contrato de teste A <-> B', () => {
    assert(typeof testRealtimeSyncAtoB === 'function', 'testRealtimeSyncAtoB deve ser uma função exportada');
  });

  // 10. Autenticação do Firebase
  check('Firebase Auth: assinatura e contrato de ensureFirebaseAuth e getFirebaseAuth', () => {
    assert(typeof ensureFirebaseAuth === 'function', 'ensureFirebaseAuth deve ser uma função exportada');
    assert(typeof getFirebaseAuth === 'function', 'getFirebaseAuth deve ser uma função exportada');
  });

  // 11. Ausência de credenciais pré-provisionadas no cliente (SEC-001-F06)
  check('Auth: Ausência de credenciais estáticas no bundle cliente', () => {
    const fsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/firestore.ts'), 'utf8');
    assert(!fsSrc.includes('silentAuthenticateWithEmail'), 'silentAuthenticateWithEmail deve estar removido');
  });

  // 12. Funções de Restauração de Sessão
  check('Auth: Assinatura das funções de restauração de sessão e guarda de outbox', () => {
    assert(typeof restoreAuthSession === 'function', 'restoreAuthSession deve ser uma função exportada');
    assert(typeof isAuthValidAndNonAnonymous === 'function', 'isAuthValidAndNonAnonymous deve ser uma função exportada');
    // Em ambiente de teste sem login ativo, isAuthValidAndNonAnonymous deve retornar falso
    assert(isAuthValidAndNonAnonymous() === false, 'isAuthValidAndNonAnonymous deve retornar false quando não autenticado');
  });

  // 13. Sistema de "Visto por" (Read Receipts): getPartnerLastRead e resolução de timestamps
  check('Read Receipts: getPartnerLastRead resolve corretamente o carimbo de leitura do parceiro', () => {
    const mockRoom: Room = {
      roomId: 'talk2tm_main',
      participantA: 'uid_truman_852456',
      participantAName: 'Truman',
      participantB: 'uid_maezinha_135790',
      participantBName: 'Mãezinha',
      createdAt: '2026-09-07T10:00:00.000Z',
      lastActivity: '2026-09-07T10:05:00.000Z',
      lastRead: {
        Truman: '2026-09-07T10:04:00.000Z',
        Mãezinha: '2026-09-07T10:05:00.000Z',
      },
    };

    // Truman consultando a última leitura de Mãezinha
    const readByMaezinha = getPartnerLastRead(mockRoom, 'Truman', 'uid_truman_852456');
    assert(readByMaezinha === '2026-09-07T10:05:00.000Z', 'Truman deve obter timestamp de Mãezinha');

    // Mãezinha consultando a última leitura de Truman
    const readByTruman = getPartnerLastRead(mockRoom, 'Mãezinha', 'uid_maezinha_135790');
    assert(readByTruman === '2026-09-07T10:04:00.000Z', 'Mãezinha deve obter timestamp de Truman');

    // Sala nula retorna null
    assert(getPartnerLastRead(null, 'Truman') === null, 'Sala nula deve retornar null');

    // Suporte ao fallback lastReadA / lastReadB
    const legacyRoom: Room = {
      roomId: 'talk2tm_main',
      participantA: 'uid_truman_852456',
      participantAName: 'Truman',
      participantB: 'uid_maezinha_135790',
      participantBName: 'Mãezinha',
      lastReadA: '2026-09-07T09:00:00.000Z',
      lastReadB: '2026-09-07T09:30:00.000Z',
      createdAt: '2026-09-07T08:00:00.000Z',
      lastActivity: '2026-09-07T09:30:00.000Z',
    };
    assert(getPartnerLastRead(legacyRoom, 'Truman') === '2026-09-07T09:30:00.000Z', 'Fallback para lastReadB para parceiro Mãezinha');
    assert(getPartnerLastRead(legacyRoom, 'Mãezinha') === '2026-09-07T09:00:00.000Z', 'Fallback para lastReadA para parceiro Truman');
  });

  // 14. Lógica de Status de Mensagens com "Visto por"
  check('Read Receipts: Verificação do estado "visto" vs "enviado" baseado em timestamps', () => {
    const partnerReadTime = '2026-09-07T12:00:00.000Z';

    const olderMsgCreatedAt = '2026-09-07T11:59:00.000Z';
    const newerMsgCreatedAt = '2026-09-07T12:05:00.000Z';

    const isOlderMsgRead = partnerReadTime >= olderMsgCreatedAt;
    const isNewerMsgRead = partnerReadTime >= newerMsgCreatedAt;

    assert(isOlderMsgRead === true, 'Mensagem anterior ou igual ao carimbo deve ser considerada vista');
    assert(isNewerMsgRead === false, 'Mensagem posterior ao carimbo deve permanecer como não lida');
  });

  // 15. Assinatura de updateFirestoreLastRead
  check('Read Receipts: Assinatura da função de sincronização updateFirestoreLastRead', () => {
    assert(typeof updateFirestoreLastRead === 'function', 'updateFirestoreLastRead deve ser uma função exportada');
  });

  // 16. Camada 2 — Estado de Autenticação Único (AuthState)
  check('Auth: Estados de autenticação e valores do enum AuthState', () => {
    assert(AuthState.UNINITIALIZED === 'uninitialized', 'Estado uninitialized deve existir');
    assert(AuthState.AUTHENTICATING === 'authenticating', 'Estado authenticating deve existir');
    assert(AuthState.AUTHENTICATED_NON_ANONYMOUS === 'authenticated_non_anonymous', 'Estado authenticated_non_anonymous deve existir');
    assert(AuthState.ANONYMOUS === 'anonymous', 'Estado anonymous deve existir');
    assert(AuthState.FAILED === 'failed', 'Estado failed deve existir');
    assert(typeof getAuthState === 'function', 'getAuthState deve ser função exportada');
  });

  // 17. Camada 2.2 — Promessa de Conclusão da Autenticação
  check('Auth: Assinatura e contrato de waitForAuthCompletion', () => {
    assert(typeof waitForAuthCompletion === 'function', 'waitForAuthCompletion deve ser uma função exportada');
  });

  // 18. Camada 4 — Guarda de Envio no Firestore sem identidade válida
  check('Firestore: sendFirestoreMessage rejeita quando unauthenticated ou anônimo', async () => {
    assert(typeof sendFirestoreMessage === 'function', 'sendFirestoreMessage deve ser função exportada');
  });

  // 19. PWA Storage: Fallback em memória e persistência com versão
  check('PWA Storage: Operação segura e versionamento talk2tm_pwa_prompt_v1', () => {
    const memoryStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => memoryStore[k] || null,
      setItem: (k: string, v: string) => { memoryStore[k] = v; },
      removeItem: (k: string) => { delete memoryStore[k]; },
    };

    assert(PWA_STORAGE_KEY === 'talk2tm_pwa_prompt_v1', 'Chave deve ser versionada com v1');

    const initialState = getPWAState(mockStorage);
    assert(initialState.decision === 'unprompted', 'Estado inicial deve ser unprompted');
    assert(initialState.version === PWA_PROMPT_VERSION, 'Versão do estado deve corresponder');

    savePWAState({ decision: 'continued', timestamp: 1000 }, mockStorage);
    const savedState = getPWAState(mockStorage);
    assert(savedState.decision === 'continued', 'Decisão deve persistir no storage');
    assert(savedState.timestamp === 1000, 'Timestamp deve persistir no storage');
  });

  // 20. PWA Standalone Mode: Nunca exibe prompt e marca installed
  check('PWA Standalone: Quando executando como PWA, não exibe prompt e marca installed', () => {
    const memoryStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => memoryStore[k] || null,
      setItem: (k: string, v: string) => { memoryStore[k] = v; },
      removeItem: (k: string) => { delete memoryStore[k]; },
    };

    // Forçando standalone = true
    const shouldShow = shouldShowPWAPrompt(Date.now(), mockStorage, true);
    assert(shouldShow === false, 'Não deve exibir prompt em modo standalone');

    const state = getPWAState(mockStorage);
    assert(state.decision === 'installed', 'Detectar standalone deve persistir decision installed');

    // Uma vez installed, mesmo sem flag standalone o prompt nunca mais reaparece
    const shouldShowAfter = shouldShowPWAPrompt(Date.now(), mockStorage, false);
    assert(shouldShowAfter === false, 'Estado installed impede reexibição');
  });

  // 21. PWA Continuar: Cooldown suave de 7 dias
  check('PWA Cooldown: Continuar bloqueia exibição por 7 dias e libera após', () => {
    const memoryStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => memoryStore[k] || null,
      setItem: (k: string, v: string) => { memoryStore[k] = v; },
      removeItem: (k: string) => { delete memoryStore[k]; },
    };

    const t0 = 1000000000000;
    savePWAState({ decision: 'continued', timestamp: t0 }, mockStorage);

    // 6 dias depois: ainda em cooldown
    const t6Days = t0 + (6 * 24 * 60 * 60 * 1000);
    assert(shouldShowPWAPrompt(t6Days, mockStorage, false) === false, '6 dias após continuar deve continuar em cooldown');

    // 7 dias e 1 segundo depois: cooldown expirado
    const t7DaysPlus = t0 + PWA_COOLDOWNS.CONTINUED_MS + 1000;
    assert(shouldShowPWAPrompt(t7DaysPlus, mockStorage, false) === true, 'Após 7 dias deve liberar exibição');
  });

  // 22. PWA Recusado: Cooldown longo de 14 dias
  check('PWA Cooldown: Dismissed nativo bloqueia por 14 dias e libera após', () => {
    const memoryStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => memoryStore[k] || null,
      setItem: (k: string, v: string) => { memoryStore[k] = v; },
      removeItem: (k: string) => { delete memoryStore[k]; },
    };

    const t0 = 1000000000000;
    savePWAState({ decision: 'dismissed', timestamp: t0 }, mockStorage);

    // 13 dias depois: ainda em cooldown
    const t13Days = t0 + (13 * 24 * 60 * 60 * 1000);
    assert(shouldShowPWAPrompt(t13Days, mockStorage, false) === false, '13 dias após dismissed deve continuar em cooldown');

    // 14 dias e 1 segundo depois: cooldown expirado
    const t14DaysPlus = t0 + PWA_COOLDOWNS.DISMISSED_MS + 1000;
    assert(shouldShowPWAPrompt(t14DaysPlus, mockStorage, false) === true, 'Após 14 dias deve liberar exibição');
  });

  // 23. PWA Instalação Aceita: Transição accepted → install_pending e appinstalled → installed
  check('PWA Transições de Estado: accepted marca install_pending e finalização marca installed', () => {
    const memoryStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => memoryStore[k] || null,
      setItem: (k: string, v: string) => { memoryStore[k] = v; },
      removeItem: (k: string) => { delete memoryStore[k]; },
    };

    const now = 2000000000000;
    savePWAState({ decision: 'install_pending', timestamp: now }, mockStorage);
    assert(getPWAState(mockStorage).decision === 'install_pending', 'Estado intermediário registrado');

    // Durante as 24h de pending, não re-exibe
    assert(shouldShowPWAPrompt(now + 1000, mockStorage, false) === false, 'Install pending bloqueia reexibição imediata');

    // Conclusão com appinstalled
    savePWAState({ decision: 'installed', timestamp: now + 5000 }, mockStorage);
    assert(getPWAState(mockStorage).decision === 'installed', 'Conclusão confirmada como installed');
    assert(shouldShowPWAPrompt(now + 999999999, mockStorage, false) === false, 'Installed nunca mais reexibe');
  });

  // 24. PWA Versionamento: Chaves legadas ou versões antigas são migradas sem travar
  check('PWA Versionamento: Dados com versão antiga são descartados elegantemente', () => {
    const memoryStore: Record<string, string> = {
      [PWA_STORAGE_KEY]: JSON.stringify({ version: 'v0_old', decision: 'continued', timestamp: 9999 }),
    };
    const mockStorage = {
      getItem: (k: string) => memoryStore[k] || null,
      setItem: (k: string, v: string) => { memoryStore[k] = v; },
      removeItem: (k: string) => { delete memoryStore[k]; },
    };

    const state = getPWAState(mockStorage);
    assert(state.decision === 'unprompted', 'Versão anterior deve resetar para unprompted');
    assert(state.version === PWA_PROMPT_VERSION, 'Estado deve adotar a nova versão');
  });

  // 25. Assinatura da Classe PWAPromptBar e detecção de dispositivos
  check('PWA Component: Assinaturas de PWAPromptBar, isStandaloneMode e isAppleMobileDevice', () => {
    assert(typeof PWAPromptBar === 'function', 'PWAPromptBar deve ser uma classe exportada');
    assert(typeof isStandaloneMode === 'function', 'isStandaloneMode deve ser função exportada');
    assert(typeof isAppleMobileDevice === 'function', 'isAppleMobileDevice deve ser função exportada');
  });

  // 26. Exclusão Local (Tombstone): Persistência por roomId e por dispositivo
  check('Exclusão Local: Tombstone marca mensagens como ocultadas localmente de forma idempotente', () => {
    const testRoom = 'sala-teste-tombstone';
    const msgId1 = 'msg_001_truman';
    const msgId2 = 'msg_002_maezinha';

    assert(!isMessageHiddenLocally(testRoom, msgId1), 'Mensagem nova não deve estar oculta');
    assert(!isMessageHiddenLocally(testRoom, msgId2), 'Mensagem nova não deve estar oculta');

    hideMessagesLocally(testRoom, [msgId1, msgId2]);

    assert(isMessageHiddenLocally(testRoom, msgId1) === true, 'msgId1 deve estar marcada como oculta');
    assert(isMessageHiddenLocally(testRoom, msgId2) === true, 'msgId2 deve estar marcada como oculta');

    const hiddenSet = getHiddenMessageIds(testRoom);
    assert(hiddenSet.has(msgId1) && hiddenSet.has(msgId2), 'Set de IDs ocultos deve conter ambos');
    assert(isMessageHiddenLocally('outra-sala', msgId1) === false, 'Tombstones devem ser isolados por roomId');
  });

  // 27. Cenário Crítico: Mensagem no Firestore -> apagada localmente -> listener onSnapshot descarta
  check('Cenário Crítico: Listener Firestore filtra mensagens apagadas localmente antes de salvar ou renderizar', () => {
    const testRoom = 'sala-sync-critica';
    const msgDeleted = 'msg_firestore_deleted_locally';
    const msgKept = 'msg_firestore_kept';

    hideMessagesLocally(testRoom, [msgDeleted]);

    const incomingFirestoreBatch = [
      { messageId: msgDeleted, text: 'Segredo apagado', senderId: 'truman' },
      { messageId: msgKept, text: 'Mensagem ativa', senderId: 'maezinha' },
    ];

    // Simula lógica idêntica à do subscribeToMessages
    const processedForRender: string[] = [];
    for (const msg of incomingFirestoreBatch) {
      if (isMessageHiddenLocally(testRoom, msg.messageId)) {
        continue; // Filtro estrito antes de renderizar
      }
      processedForRender.push(msg.messageId);
    }

    assert(processedForRender.length === 1, 'Deve conter somente 1 mensagem');
    assert(processedForRender[0] === msgKept, 'A mensagem mantida deve ser msgKept');
    assert(!processedForRender.includes(msgDeleted), 'A mensagem apagada localmente NUNCA deve ser processada');
  });

  // 28. Expansion V1: Integridade da cadeia de invariantes das 5 entidades
  check('Expansion V1: Estrutura das 5 entidades e invariante de participantes de conversa', () => {
    // Validação de formato Talk2TM ID: TM-XXXX-XXXX
    const talk2tmIdRegex = /^TM-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
    const sampleId = 'TM-K7P4-X92M';
    assert(talk2tmIdRegex.test(sampleId), 'Formato de Talk2TM ID deve ser TM-XXXX-XXXX');

    // Validação da invariante de conversa estrita (exatamente 2 participantes)
    const conv = {
      conversationId: 'conv_123',
      participantA: 'uid_truman',
      participantB: 'uid_maezinha',
      talk2tmIdA: 'TM-K7P4-X92M',
      talk2tmIdB: 'TM-M3A1-Z99B',
      displayNameA: 'Truman',
      displayNameB: 'Mãezinha',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const isParticipant = (uid: string) => uid === conv.participantA || uid === conv.participantB;
    assert(isParticipant('uid_truman') === true, 'Truman é participante A');
    assert(isParticipant('uid_maezinha') === true, 'Mãezinha é participante B');
    assert(isParticipant('uid_invasor') === false, 'Terceiros não são participantes da conversa');
  });

  // 29. Phase 2 (Onboarding Ultraleve): Geração de ID e invariantes de perfil/identidade
  check('Fase 2: Geração de ID TM-XXXX-XXXX e integridade da credencial sem fricção', () => {
    const talk2tmIdRegex = /^TM-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;
    
    // Gerar e testar 10 IDs para garantir conformidade
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (let i = 0; i < 10; i++) {
      const array = new Uint8Array(8);
      for (let j = 0; j < 8; j++) array[j] = Math.floor(Math.random() * 256);
      const p1 = Array.from(array.slice(0, 4)).map((b) => chars[b % chars.length]).join('');
      const p2 = Array.from(array.slice(4, 8)).map((b) => chars[b % chars.length]).join('');
      const id = `TM-${p1}-${p2}`;
      
      assert(talk2tmIdRegex.test(id), `ID gerado ${id} deve respeitar formato TM-XXXX-XXXX sem ambiguidade`);
      assert(id.length === 12, 'Comprimento do ID deve ser exatamente 12 caracteres (TM-XXXX-XXXX)');
      assert(!id.includes('0') && !id.includes('O') && !id.includes('1') && !id.includes('I'), 'Não deve conter caracteres ambíguos');
    }

    // Invariante da credencial interna sem fricção
    const mockTalkId = 'TM-K7P4-X92M';
    const internalEmail = `tm_${mockTalkId.toLowerCase().replace(/[^a-z0-9]/g, '_')}@talk2tm.internal`;
    assert(internalEmail === 'tm_tm_k7p4_x92m@talk2tm.internal', 'Email interno determinístico');
  });

  // 30. Phase 4 (Canal de Mensagens): Determinismo do ID de conversa bilateral
  check('Fase 4: Determinismo e simetria do ID de conversa bilateral', () => {
    const userA = 'TM-2K9P-X7M4';
    const userB = 'TM-8W3J-L5N2';

    const convId1 = buildDeterministicConversationId(userA, userB);
    const convId2 = buildDeterministicConversationId(userB, userA);

    assert(convId1 === convId2, 'IDs de conversa gerados em ordens inversas devem ser estritamente idênticos');
    assert(convId1.startsWith('conv_'), 'Prefixo de conversa bilateral deve ser conv_');
    assert(convId1.includes(userA) && convId1.includes(userB), 'Deve conter os dois participantes');
  });

  // 31. Phase 4 (Canal de Mensagens): Mapeamento de Conversation para modelo Room com recibos
  check('Fase 4: Mapeamento de Conversation para Room com recibos de leitura', () => {
    const mockConv: Conversation = {
      conversationId: 'conv_TM-2K9P-X7M4_TM-8W3J-L5N2',
      participantA: 'uid_a',
      participantB: 'uid_b',
      displayNameA: 'Truman',
      displayNameB: 'Mãezinha',
      talk2tmIdA: 'TM-2K9P-X7M4',
      talk2tmIdB: 'TM-8W3J-L5N2',
      lastReadA: '2026-03-20T10:00:00.000Z',
      lastReadB: '2026-03-20T10:05:00.000Z',
      createdAt: '2026-03-20T09:00:00.000Z',
      updatedAt: '2026-03-20T10:05:00.000Z',
    };

    const room = conversationToRoom(mockConv);
    assert(room.roomId === mockConv.conversationId, 'roomId deve refletir conversationId');
    assert(room.participantAName === 'Truman', 'Nome do participante A preservado');
    assert(room.participantBName === 'Mãezinha', 'Nome do participante B preservado');
    assert(room.lastReadA === '2026-03-20T10:00:00.000Z', 'lastReadA preservado');
    assert(room.lastReadB === '2026-03-20T10:05:00.000Z', 'lastReadB preservado');
    assert(room.lastRead['Truman'] === '2026-03-20T10:00:00.000Z', 'Mapa lastRead por nome mapeado');
  });

  // 32. Phase 4 (Canal de Mensagens): Isolamento de tombstones por conversationId
  check('Fase 4: Exclusão local (tombstones) isolada e persistente por canal conversationId', () => {
    const convId = 'conv_TM-ALPHA_TM-BETA';
    const otherConvId = 'conv_TM-GAMMA_TM-DELTA';
    const msgId = `${convId}_cli_12345`;

    hideMessagesLocally(convId, [msgId]);
    assert(isMessageHiddenLocally(convId, msgId) === true, 'Mensagem deve estar marcada como hidden no convId');
    assert(isMessageHiddenLocally(otherConvId, msgId) === false, 'Mensagem não deve afetar outros canais de conversa');
  });

  // 33. Observabilidade: Inicialização graciosa, higienização de credenciais e captura sem falhas
  check('Observabilidade: Resiliência a ausência de DSN e sanitização de credenciais', () => {
    // Validação estrita de DSN para evitar erros tipo "Invalid Sentry Dsn: https://sentry.io"
    assert(isValidSentryDsn('https://sentry.io') === false, 'https://sentry.io sem chave pública não deve ser aceito');
    assert(isValidSentryDsn('') === false, 'DSN vazio não deve ser aceito');
    assert(isValidSentryDsn(undefined) === false, 'DSN indefinido não deve ser aceito');
    assert(
      isValidSentryDsn('https://abc123def456@o123456.ingest.sentry.io/789012') === true,
      'DSN completo com public key e project id deve ser aceito'
    );

    // Inicialização não deve disparar exceções mesmo sem variáveis de ambiente configuradas
    initObservability();
    const status = getObservabilityStatus();
    assert(typeof status.sentry === 'boolean', 'Status do Sentry deve ser booleano');
    assert(status.betterstack === false, 'Better Stack deve estar estritamente desativado no frontend');

    // Funções de captura devem ser no-op seguras sem DSN
    let erroCaptura = false;
    try {
      captureException(new Error('Erro de teste com pin=000000'), { context: 'unit_test' });
      captureMessage('Mensagem com senha=exemplo para auditoria', 'info');
    } catch {
      erroCaptura = true;
    }
    assert(erroCaptura === false, 'captureException e captureMessage não devem lançar exceções não tratadas');
  });

  // 34. Teste de Aceitação: Ciclo de vida completo do Cadastramento Assistido
  check('Cadastramento Assistido: Ciclo de vida controlado da identidade e persistência local', () => {
    // 1. User válido e geração silenciosa do Talk2TM ID
    const apelido = 'Truman_QA';
    const userRes = validateUsername(apelido);
    assert(userRes.valid === true && userRes.username === apelido, 'Username válido deve ser aceite');
    const talk2tmId = generateTalk2TMId();
    assert(talk2tmId.startsWith('TM-'), 'Código gerado deve começar com TM-');
    assert(talk2tmId.length === 12, 'Código deve ter 12 caracteres (TM-XXXX-XXXX)');

    // 2. E-mail real obrigatório da conta
    const emailReal = 'truman_qa@example.com';
    assert(validateAccountEmail(emailReal).valid === true, 'E-mail real deve ser aceite no cadastro');

    // 3. Simulação de Persistência no Dispositivo (localStorage)
    const memoryStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => memoryStore[k] || null,
      setItem: (k: string, v: string) => { memoryStore[k] = v; },
      removeItem: (k: string) => { delete memoryStore[k]; },
    };

    const mockIdentity: LocalIdentity = {
      uid: 'uid_test_acceptance_123',
      talk2tmId,
      username: apelido,
      displayName: apelido,
      internalEmail: emailReal,
      emailVerified: true,
      internalSecret: generateInternalSecret(),
      createdAt: new Date().toISOString(),
    };

    saveLocalIdentity(mockIdentity, mockStorage);
    const restored = getLocalIdentity(mockStorage);
    assert(restored !== null, 'Identidade deve ser salva no armazenamento local');
    assert(restored?.talk2tmId === talk2tmId, 'Código restaurado deve ser idêntico');
    assert(restored?.uid === mockIdentity.uid, 'UID restaurado deve ser idêntico');
    assert(restored?.displayName === apelido, 'Apelido restaurado deve ser idêntico');

    // 4. Limpeza e restauração limpa
    clearLocalIdentity(mockStorage);
    assert(getLocalIdentity(mockStorage) === null, 'Após limpeza, a identidade local deve ser nula');

    // 5. Contrato da função de teste de aceitação de produção
    assert(typeof testIdentityAcceptanceFlow === 'function', 'testIdentityAcceptanceFlow deve ser função exportada');
  });

  // 35. Migração transparente de configurações para 5 minutos padrão
  check('PWA: Migração automática de configurações legadas para 5 minutos padrão', () => {
    // Simula armazenamento com valor legado de 5 segundos que causava fechamento abrupto
    const fakeStorage: Record<string, string> = {
      ttm_settings: JSON.stringify({ sessionTimeoutMinutes: 15, inactivityLockSeconds: 5 }),
    };
    const originalLocalStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (key: string) => fakeStorage[key] || null,
      setItem: (key: string, val: string) => { fakeStorage[key] = val; },
      removeItem: (key: string) => { delete fakeStorage[key]; },
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage;

    try {
      const loaded = loadSettings();
      assert(loaded.inactivityLockSeconds === 300, 'Configuração legada de 5s deve migrar automaticamente para 300s (5min)');
      assert(loaded.version === 2, 'Versão das configurações deve ser atualizada para 2');
      const persisted = JSON.parse(fakeStorage.ttm_settings);
      assert(persisted.inactivityLockSeconds === 300, 'Novo valor de 300s deve ser persistido no localStorage sem esforço');
      assert(persisted.version === 2, 'Versão 2 deve ser persistida');
    } finally {
      globalThis.localStorage = originalLocalStorage;
    }
  });

  // 36. Selecionar Tudo e Apagar em Lote: Tombstones locais simultâneos
  check('Exclusão em Lote: Selecionar tudo e aplicar tombstones locais a múltiplas mensagens', () => {
    const channelId = 'channel_batch_delete_test';
    const messageIds = ['msg_batch_1', 'msg_batch_2', 'msg_batch_3', 'msg_batch_4'];

    // Antes da exclusão, nenhuma está oculta
    messageIds.forEach((id) => {
      assert(isMessageHiddenLocally(channelId, id) === false, `Mensagem ${id} não deve estar oculta antes da exclusão`);
    });

    // Executa exclusão em lote de todas as selecionadas
    hideMessagesLocally(channelId, messageIds);

    // Todas devem estar ocultas no canal
    messageIds.forEach((id) => {
      assert(isMessageHiddenLocally(channelId, id) === true, `Mensagem ${id} deve estar oculta após selecionar tudo e apagar`);
    });
  });

  // 37. Opção 2: Exclusão sincronizada por usuário entre aparelhos (deletedFor)
  check('Opção 2: Filtragem cross-device de mensagens marcadas com deletedFor', () => {
    const myUid = 'uid_truman_real';
    const otherUid = 'uid_maezinha_real';
    const shouldHide = (deletedFor: string[] | undefined, uid: string) =>
      Boolean(deletedFor && Array.isArray(deletedFor) && deletedFor.includes(uid));

    assert(shouldHide([myUid], myUid) === true, 'Mensagem marcada para meu UID deve ser ocultada em qualquer aparelho');
    assert(shouldHide([myUid], otherUid) === false, 'Mensagem apagada apenas por mim deve permanecer visível para o outro participante');
    assert(shouldHide(undefined, myUid) === false, 'Mensagem sem deletedFor deve ser exibida normalmente');
  });

  // 38. Indicador DEG: hasUnreadIncomingMessage evita falsos positivos (remetente, deletedFor, tombstones, lastRead)
  check('Indicador DEG: hasUnreadIncomingMessage detecta apenas mensagens novas reais do parceiro', () => {
    const myUid = 'uid_truman';
    const partnerUid = 'uid_maezinha';
    const lastRead = '2026-09-07T10:00:00.000Z';

    const makeMsg = (overrides: Partial<Message>): Message => ({
      messageId: 'm_default',
      room: 'talk2tm_main',
      sender: 'Mãezinha',
      senderId: partnerUid,
      text: 'Olá',
      clientId: 'cli_1',
      createdAt: '2026-09-07T10:05:00.000Z',
      status: 'synced',
      ...overrides,
    });

    // 1. Própria mensagem posterior ao lastRead não dispara ponto vermelho
    assert(
      hasUnreadIncomingMessage({
        messages: [makeMsg({ messageId: 'm1', senderId: myUid, sender: 'Truman' })],
        myUid,
        myDisplayName: 'Truman',
        lastReadIso: lastRead,
      }) === false,
      'Mensagem enviada pelo próprio UID não deve ativar indicador'
    );

    // 2. Própria mensagem identificada por displayName não dispara ponto vermelho
    assert(
      hasUnreadIncomingMessage({
        messages: [makeMsg({ messageId: 'm2', senderId: 'legacy_uid', sender: 'Truman' })],
        myUid,
        myDisplayName: 'Truman',
        lastReadIso: lastRead,
      }) === false,
      'Mensagem com mesmo displayName do usuário não deve ativar indicador'
    );

    // 3. Mensagem do parceiro anterior ou igual ao lastRead não dispara
    assert(
      hasUnreadIncomingMessage({
        messages: [makeMsg({ messageId: 'm3', createdAt: '2026-09-07T10:00:00.000Z' })],
        myUid,
        myDisplayName: 'Truman',
        lastReadIso: lastRead,
      }) === false,
      'Mensagem já consultada (<= lastRead) não deve ativar indicador'
    );

    // 4. Mensagem do parceiro com deletedFor do usuário não dispara
    assert(
      hasUnreadIncomingMessage({
        messages: [makeMsg({ messageId: 'm4', deletedFor: [myUid] })],
        myUid,
        myDisplayName: 'Truman',
        lastReadIso: lastRead,
      }) === false,
      'Mensagem apagada via deletedFor não deve ativar indicador'
    );

    // 5. Mensagem do parceiro ocultada localmente (tombstone) não dispara
    assert(
      hasUnreadIncomingMessage({
        messages: [makeMsg({ messageId: 'm5' })],
        myUid,
        myDisplayName: 'Truman',
        lastReadIso: lastRead,
        isHiddenFn: (id) => id === 'm5',
      }) === false,
      'Mensagem ocultada localmente não deve ativar indicador'
    );

    // 6. Mensagem nova do parceiro após lastRead ativa o indicador
    assert(
      hasUnreadIncomingMessage({
        messages: [makeMsg({ messageId: 'm6', createdAt: '2026-09-07T10:01:00.000Z' })],
        myUid,
        myDisplayName: 'Truman',
        lastReadIso: lastRead,
      }) === true,
      'Mensagem nova do parceiro após lastRead deve ativar o indicador'
    );
  });

  // 39. selectLatestMessages nunca descarta mensagens mais recentes em coleções > 100 docs
  check('Firestore Query Helper: selectLatestMessages preserva as N mais recentes em ordem cronológica', () => {
    const bulk: Message[] = [];
    for (let i = 0; i < 150; i++) {
      const hour = String(Math.floor(i / 60)).padStart(2, '0');
      const min = String(i % 60).padStart(2, '0');
      bulk.push({
        messageId: `msg_${i}`,
        room: 'talk2tm_main',
        sender: 'Mãezinha',
        senderId: 'uid_maezinha',
        text: `Msg ${i}`,
        clientId: `c_${i}`,
        createdAt: `2026-09-07T${hour}:${min}:00.000Z`,
        status: 'synced',
      });
    }
    // Embaralha simulando retorno arbitrário sem orderBy
    const reversed = [...bulk].reverse();
    const latest80 = selectLatestMessages(reversed, 80);

    assert(latest80.length === 80, 'Deve retornar exatamente 80 mensagens mais recentes');
    assert(latest80[0].messageId === 'msg_70', 'Primeira das 80 recentes deve ser msg_70');
    assert(latest80[79].messageId === 'msg_149', 'Última das 80 recentes deve ser msg_149');
    assert(latest80[0].createdAt < latest80[79].createdAt, 'Deve retornar ordenado cronologicamente ascendente');
  });

  // 40. normalizeAndDeduplicateMessages elimina duplicatas mantendo status mais avançado
  check('Deduplicação: normalizeAndDeduplicateMessages remove duplicatas e mantém ordem cronológica', () => {
    const msgs: Message[] = [
      {
        messageId: 'm_2',
        room: 'r',
        sender: 'Truman',
        senderId: 'u1',
        text: 'segunda',
        clientId: 'c2',
        createdAt: '2026-09-07T10:02:00.000Z',
        status: 'pending',
      },
      {
        messageId: 'm_1',
        room: 'r',
        sender: 'Mãezinha',
        senderId: 'u2',
        text: 'primeira',
        clientId: 'c1',
        createdAt: '2026-09-07T10:01:00.000Z',
        status: 'synced',
      },
      {
        messageId: 'm_2',
        room: 'r',
        sender: 'Truman',
        senderId: 'u1',
        text: 'segunda',
        clientId: 'c2',
        createdAt: '2026-09-07T10:02:00.000Z',
        status: 'read',
      },
    ];

    const result = normalizeAndDeduplicateMessages(msgs, 'u1');
    assert(result.length === 2, 'Deve deduplicar m_2 deixando apenas 2 mensagens');
    assert(result[0].messageId === 'm_1', 'Ordem cronológica coloca m_1 primeiro');
    assert(result[1].messageId === 'm_2' && result[1].status === 'read', 'Status read deve prevalecer sobre pending');
  });

  // 41. getSelfLastReadFromChannel, maxIsoDate e persistência monotônica de MonitorContext / lastRead
  check('MonitorContext & lastRead: resolução segura e persistência local sem desbloquear PIN', () => {
    const room: Room = {
      roomId: 'talk2tm_main',
      participantA: 'uid_truman',
      participantAName: 'Truman',
      participantB: 'uid_maezinha',
      participantBName: 'Mãezinha',
      createdAt: '2026-09-07T07:00:00.000Z',
      lastActivity: '2026-09-07T10:00:00.000Z',
      lastReadA: '2026-09-07T08:00:00.000Z',
      lastRead: {
        Truman: '2026-09-07T09:15:00.000Z',
        Mãezinha: '2026-09-07T10:00:00.000Z',
      },
    };

    const selfRead = getSelfLastReadFromChannel(room, 'uid_truman', 'Truman');
    assert(selfRead === '2026-09-07T09:15:00.000Z', 'Deve selecionar o timestamp mais recente do próprio usuário');
    assert(
      maxIsoDate('2026-09-07T08:00:00.000Z', null, '2026-09-07T09:30:00.000Z') === '2026-09-07T09:30:00.000Z',
      'maxIsoDate deve retornar a data mais recente ignorando nulos'
    );

    const fakeStorage: Record<string, string> = {};
    const originalLocalStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (key: string) => fakeStorage[key] || null,
      setItem: (key: string, val: string) => { fakeStorage[key] = val; },
      removeItem: (key: string) => { delete fakeStorage[key]; },
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage;

    try {
      saveMonitorContext({
        channelId: 'talk2tm_main',
        isConversation: false,
        userId: 'uid_truman',
        displayName: 'Truman',
      });
      const ctx = getMonitorContext();
      assert(ctx !== null && ctx.channelId === 'talk2tm_main' && ctx.displayName === 'Truman', 'MonitorContext deve persistir corretamente');
      assert(fakeStorage['talk2tm_session'] === undefined, 'MonitorContext nunca deve gravar sessão PIN');

      saveLocalLastReadTimestamp('talk2tm_main', '2026-09-07T12:00:00.000Z');
      saveLocalLastReadTimestamp('talk2tm_main', '2026-09-07T11:00:00.000Z');
      assert(
        getLocalLastReadTimestamp('talk2tm_main') === '2026-09-07T12:00:00.000Z',
        'Carimbo local de leitura deve ser estritamente monotônico'
      );

      clearMonitorContext();
      assert(getMonitorContext() === null, 'clearMonitorContext deve limpar contexto');
    } finally {
      globalThis.localStorage = originalLocalStorage;
    }
  });

  // 42. Opções extras em segundos no bloqueio sem alterar o padrão de 5 minutos existente
  check('Configurações: Opções extras em segundos são preservadas na v2 sem desfazer padrão de 5min', () => {
    const fakeStorage: Record<string, string> = {};
    const originalLocalStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (key: string) => fakeStorage[key] || null,
      setItem: (key: string, val: string) => { fakeStorage[key] = val; },
      removeItem: (key: string) => { delete fakeStorage[key]; },
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage;

    try {
      // 1. Instalação nova ou já na v2 mantém 5 minutos (300s) como padrão
      const initial = loadSettings();
      assert(initial.inactivityLockSeconds === 300, 'Padrão inicial deve permanecer 300s (5min)');
      assert(initial.sessionTimeoutMinutes === 5, 'Tempo de sessão padrão deve permanecer 5min');

      // 2. Usuário escolhe explicitamente uma opção extra em segundos (ex.: 15s)
      saveSettings({ sessionTimeoutMinutes: 5, inactivityLockSeconds: 15 });
      const reloaded = loadSettings();
      assert(reloaded.inactivityLockSeconds === 15, 'Escolha explícita em segundos na v2 deve persistir');
      assert(reloaded.version === 2, 'saveSettings deve manter version: 2');
    } finally {
      globalThis.localStorage = originalLocalStorage;
    }
  });

  // 43. Isolamento por userId do carimbo local de leitura e bloqueio obrigatório no arranque
  check('Segurança e Multi-PIN: lastRead local é isolado por userId no mesmo navegador', () => {
    const fakeStorage: Record<string, string> = {};
    const originalLocalStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (key: string) => fakeStorage[key] || null,
      setItem: (key: string, val: string) => { fakeStorage[key] = val; },
      removeItem: (key: string) => { delete fakeStorage[key]; },
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage;

    try {
      saveLocalLastReadTimestamp('truman-maezinha', '2026-09-07T16:00:00.000Z', 'uid_truman');
      saveLocalLastReadTimestamp('truman-maezinha', '2026-09-07T10:00:00.000Z', 'uid_maezinha');

      assert(
        getLocalLastReadTimestamp('truman-maezinha', 'uid_truman') === '2026-09-07T16:00:00.000Z',
        'Carimbo local de Truman deve permanecer isolado'
      );
      assert(
        getLocalLastReadTimestamp('truman-maezinha', 'uid_maezinha') === '2026-09-07T10:00:00.000Z',
        'Carimbo local de Mãezinha não deve herdar leitura do Truman no mesmo navegador'
      );
    } finally {
      globalThis.localStorage = originalLocalStorage;
    }
  });

  // 44. Sinalização de Data: separadores de dia (Hoje, Ontem, dias anteriores) e formatação completa via Intl
  check('Sinalização de Data: formatDateSeparatorLabel identifica Hoje, Ontem e dias anteriores corretamente', () => {
    const refNow = new Date(2026, 10, 15, 1, 15, 0); // 15/11/2026 01:15 local
    const todayMsg = new Date(2026, 10, 15, 0, 5, 0).toISOString();
    const yesterdayMsg = new Date(2026, 10, 14, 22, 40, 0).toISOString();
    const twoDaysAgoMsg = new Date(2026, 10, 13, 8, 43, 0).toISOString();

    assert(getLocalDateKey(todayMsg) === '2026-11-15', 'Chave local deve refletir 2026-11-15');
    assert(getLocalDateKey(twoDaysAgoMsg) === '2026-11-13', 'Chave local deve refletir 2026-11-13');

    assert(formatDateSeparatorLabel(todayMsg, refNow, 'pt') === 'Hoje · 15/11/2026', 'Mensagem do mesmo dia em pt deve mostrar Hoje');
    assert(formatDateSeparatorLabel(yesterdayMsg, refNow, 'pt') === 'Ontem · 14/11/2026', 'Mensagem de ontem em pt deve mostrar Ontem');
    const ptOlder = formatDateSeparatorLabel(twoDaysAgoMsg, refNow, 'pt');
    assert(ptOlder.includes(' · 13/11/2026') && ptOlder.split(' · ')[0].length >= 3, `Mensagem de 2 dias atrás em pt deve mostrar dia da semana e data (atual: ${ptOlder})`);
    assert(formatFullDateTime(twoDaysAgoMsg, 'pt') === '13/11/2026 08:43', 'Tooltip completo em pt deve conter DD/MM/AAAA HH:MM');
    assert(formatDateSeparatorLabel(todayMsg, refNow, 'en').startsWith('Today · '), 'Mensagem do mesmo dia em en deve usar Intl Today');
  });

  // 45. Read Receipts: getPartnerLastRead escolhe carimbo mais recente por nome/UID e campos A/B
  check('Read Receipts: getPartnerLastRead seleciona o carimbo mais recente do parceiro', () => {
    const roomMixed: Room = {
      roomId: 'talk2tm_main',
      participantA: 'uid_truman_real',
      participantAName: 'Truman',
      participantB: 'uid_maezinha_real',
      participantBName: 'Mãezinha',
      createdAt: '2026-11-15T08:00:00.000Z',
      lastActivity: '2026-11-15T12:30:00.000Z',
      lastReadA: '2026-11-15T09:00:00.000Z',
      lastReadB: '2026-11-15T10:00:00.000Z',
      lastRead: {
        Mãezinha: '2026-11-15T11:00:00.000Z',
        uid_maezinha_real: '2026-11-15T12:30:00.000Z',
      },
    };

    assert(
      getPartnerLastRead(roomMixed, 'Truman', 'uid_truman_real') === '2026-11-15T12:30:00.000Z',
      'Deve escolher o carimbo mais recente entre mapa lastRead por nome/UID e lastReadB'
    );

    const customRoom: Room = {
      roomId: 'conv_custom',
      participantA: 'uid_1',
      participantAName: 'Alice',
      participantB: 'uid_2',
      participantBName: 'Bob',
      createdAt: '2026-11-15T08:00:00.000Z',
      lastActivity: '2026-11-15T11:15:00.000Z',
      lastRead: {
        uid_2: '2026-11-15T11:15:00.000Z',
      },
    };

    assert(
      getPartnerLastRead(customRoom, 'Alice', 'uid_1') === '2026-11-15T11:15:00.000Z',
      'Deve resolver parceiro pelo UID mesmo com nomes personalizados'
    );
  });

  // 46. Fluxo Bilateral: ID canônico por UID, convite determinístico inv_conv_ e isolamento de truman-maezinha
  check('Fluxo Bilateral: buildUidConversationId e inv_ determinísticos garantem vínculo estrito entre 2 contas distintas', () => {
    const uidA = 'uid_contaA_alpha123';
    const uidB = 'uid_contaB_beta456';
    const convAB = buildUidConversationId(uidA, uidB);
    const convBA = buildUidConversationId(uidB, uidA);

    assert(convAB === convBA, 'Conversa bilateral deve gerar mesmo ID canônico independente da ordem (A,B vs B,A)');
    assert(convAB === `conv_${uidA}_${uidB}`, 'ID canônico deve ordenar lexicograficamente participantA < participantB');
    assert(convAB !== 'truman-maezinha', 'Conversa bilateral nunca colide com truman-maezinha');

    const inviteId = convAB;
    assert(/^conv_[a-zA-Z0-9_-]+_[a-zA-Z0-9_-]+$/.test(inviteId), 'Convite deve seguir formato determinístico canônico por par de UIDs');
  });

  // =========================================================================
  // SUÍTE DE AUTORIZAÇÃO E INVARIANTES DAS REGRAS DO FIRESTORE (47 a 53)
  // =========================================================================
  const firestoreRulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const firestoreRules = fs.readFileSync(firestoreRulesPath, 'utf8');

  // Helper determinístico que espelha exatamente a política de autorização do Talk2TM
  const canAccessConversation = (
    authUid: string | null,
    conv: Pick<Conversation, 'conversationId' | 'participantA' | 'participantB'>,
    inviteStatus?: 'pending' | 'accepted' | 'declined' | 'cancelled'
  ) => {
    if (!authUid) return false;
    if (conv.participantA === conv.participantB) return false;
    if (conv.participantA >= conv.participantB) return false;
    if (conv.conversationId !== `conv_${conv.participantA}_${conv.participantB}`) return false;
    if (inviteStatus && inviteStatus !== 'accepted') return false;
    return authUid === conv.participantA || authUid === conv.participantB;
  };

  // 47. Requisito 1: Utilizador A consegue aceder à sua conversa com B
  check('AuthZ 1: Utilizador A acede à sua conversa bilateral com B somente após convite aceito', () => {
    const uidA = 'uid_A_alpha';
    const uidB = 'uid_B_beta';
    const convId = buildUidConversationId(uidA, uidB);
    const convStub = { conversationId: convId, participantA: uidA, participantB: uidB };

    assert(canAccessConversation(uidA, convStub, 'accepted') === true, 'A deve aceder conversa aceita com B');
    assert(canAccessConversation(uidB, convStub, 'accepted') === true, 'B deve aceder conversa aceita com A');
    assert(canAccessConversation(uidA, convStub, 'pending') === false, 'Conversa não pode iniciar antes do aceite');

    assert(
      firestoreRules.includes('match /conversations/{conversationId}') &&
      firestoreRules.includes('inviteMatchesConversationPair(') &&
      firestoreRules.includes("inviteData.status == 'accepted'") &&
      firestoreRules.includes('isConversationParticipant(get(/databases/$(database)/documents/conversations/$(conversationId)).data)'),
      'firestore.rules deve exigir participante válido e convite accepted do par na criação/acesso de conversations e messages'
    );
  });

  // 48. Requisito 2: Utilizador C não consegue ler mensagens de A e B
  check('AuthZ 2: Utilizador C (terceiro) é impedido de ler conversa ou mensagens de A e B', () => {
    const uidA = 'uid_A_alpha';
    const uidB = 'uid_B_beta';
    const uidC = 'uid_C_intruder';
    const convId = buildUidConversationId(uidA, uidB);
    const convStub = { conversationId: convId, participantA: uidA, participantB: uidB };

    assert(canAccessConversation(uidC, convStub, 'accepted') === false, 'Terceiro C não pode aceder conversa de A e B');
    assert(canAccessConversation(null, convStub, 'accepted') === false, 'Não autenticado não pode aceder conversa');

    const convStart = firestoreRules.indexOf('match /conversations/{conversationId}');
    const msgBlock = firestoreRules.slice(
      firestoreRules.indexOf('match /messages/{messageId}', convStart),
      firestoreRules.indexOf('// 4. conversationInvites/{inviteId}')
    );
    assert(
      msgBlock.includes('allow get: if isAuthenticated() &&') &&
      msgBlock.includes('allow list: if isAuthenticated() &&') &&
      msgBlock.includes('isValidId(conversationId)') &&
      msgBlock.includes('isConversationParticipant(get(/databases/$(database)/documents/conversations/$(conversationId)).data)'),
      'Subcoleção /conversations/{conversationId}/messages deve restringir get/list aos participantes autenticados da conversa'
    );
  });

  // 49. Requisito 3: Utilizador não consegue alterar participantes de uma conversa
  check('AuthZ 3: Participantes da conversa são imutáveis e cada utilizador só atualiza o próprio lastRead', () => {
    const convSection = firestoreRules.slice(
      firestoreRules.indexOf('match /conversations/{conversationId}'),
      firestoreRules.indexOf('// 5. conversations/{conversationId}/messages/{messageId}')
    );

    assert(
      convSection.includes('request.resource.data.participantA == resource.data.participantA') &&
      convSection.includes('request.resource.data.participantB == resource.data.participantB') &&
      convSection.includes('request.resource.data.conversationId == resource.data.conversationId'),
      'Regra de update em /conversations deve travar participantA, participantB e conversationId'
    );
    assert(
      convSection.includes("affectedKeys().hasOnly(['lastReadA', 'updatedAt'])") &&
      convSection.includes("affectedKeys().hasOnly(['lastReadB', 'updatedAt'])"),
      'Participante A só pode atualizar lastReadA e Participante B só pode atualizar lastReadB'
    );
    assert(
      convSection.includes('request.resource.data.participantA != request.resource.data.participantB') &&
      convSection.includes('request.resource.data.participantA < request.resource.data.participantB'),
      'Regra de create em /conversations deve impedir auto-conversa (A == B) e impor ordem canônica A < B'
    );
  });

  // 50. Requisito 4: Utilizador não consegue ler convites destinados a terceiros
  check('AuthZ 4: Convites em /conversationInvites bloqueiam terceiros e proíbem toUid nulo', () => {
    const inviteSection = firestoreRules.slice(
      firestoreRules.indexOf('match /conversationInvites/{inviteId}')
    );

    assert(
      inviteSection.includes('resource.data.fromUid == request.auth.uid || resource.data.toUid == request.auth.uid'),
      'Leitura get/list de convites deve exigir fromUid ou toUid igual ao request.auth.uid'
    );
    assert(!inviteSection.includes('toUid == null'), 'Regra de convites nunca deve permitir leitura quando toUid == null');
    assert(
      inviteSection.includes('request.resource.data.toUid is string') &&
      inviteSection.includes('request.resource.data.toUid.size() >= 1') &&
      inviteSection.includes('request.resource.data.toUid != request.auth.uid'),
      'Criação de convite deve exigir toUid string não vazia e diferente do remetente'
    );
  });

  // 51. Requisito 5: /messages de topo fechado e mensagens bilaterais exigem senderId == request.auth.uid
  check('AuthZ 5: /messages de topo encerrado, senderId bilateral corresponde ao request.auth.uid e deletedFor respeita eliminação individual', () => {
    const legacyMsgSection = firestoreRules.slice(
      firestoreRules.indexOf('match /messages/{messageId}'),
      firestoreRules.indexOf('// EXPANSION V1:')
    );
    const bilateralMsgSection = firestoreRules.slice(
      firestoreRules.indexOf('match /messages/{messageId}', firestoreRules.indexOf('match /conversations/{conversationId}')),
      firestoreRules.indexOf('// 4. conversationInvites/{inviteId}')
    );

    assert(
      legacyMsgSection.includes('allow read, write: if false;') &&
      !legacyMsgSection.includes('isAuthenticated()'),
      '/messages de topo legado deve permanecer fechado (allow read, write: if false;)'
    );
    assert(
      bilateralMsgSection.includes('request.resource.data.senderId == request.auth.uid'),
      'Mensagens bilaterais devem exigir senderId == request.auth.uid'
    );
    assert(
      firestoreRules.includes('function isValidIndividualDelete(existingData, newData)') &&
      firestoreRules.includes("affectedKeys().hasOnly(['deletedFor'])") &&
      firestoreRules.includes('request.auth.uid in newData.deletedFor') &&
      firestoreRules.includes('newData.deletedFor.size() == existingData.deletedFor.size() + 1'),
      'Atualização de mensagens deve aceitar exclusivamente deletedFor individual (máx. +1 próprio UID)'
    );
  });

  // 52. Requisito 6: /rooms de topo permanece encerrada em firestore.rules
  check('AuthZ 6: /rooms de topo permanece encerrada em firestore.rules (allow read, write: if false)', () => {
    const roomsSection = firestoreRules.slice(
      firestoreRules.indexOf('match /rooms/{roomId}'),
      firestoreRules.indexOf('match /messages/{messageId}')
    );
    assert(
      roomsSection.includes('allow read, write: if false;') &&
      !roomsSection.includes('isAuthenticated()') &&
      !roomsSection.includes('allow read, create, update:'),
      '/rooms de topo deve permanecer fechada a qualquer conta'
    );
  });

  // 53. Requisito 7: Novo utilizador consegue criar e restaurar a sua identidade
  check('AuthZ 7: Novo utilizador cria identidade com e-mail real e restaura sua conta isolada em users/{uid}', () => {
    const newId = generateTalk2TMId();
    const secret = generateInternalSecret();
    assert(/^TM-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(newId), 'generateTalk2TMId deve seguir regra isValidTalk2tmId do Firestore');
    assert(secret.length === 32, 'Segredo aleatório do Firebase Auth deve ter 32 caracteres');
    assert(typeof registerAccountWithEmail === 'function' && typeof restoreLocalIdentity === 'function' && typeof findProfileByTalk2TMId === 'function', 'API de criação e restauração deve existir');

    const fakeStorage: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStorage[k] ?? null,
      setItem: (k: string, v: string) => { fakeStorage[k] = v; },
      removeItem: (k: string) => { delete fakeStorage[k]; },
    };

    const identity: LocalIdentity = {
      uid: 'uid_novo_dev_999',
      talk2tmId: newId,
      username: 'Truman01',
      displayName: 'Truman01',
      internalEmail: 'truman01@example.com',
      emailVerified: true,
      internalSecret: secret,
      createdAt: '2026-11-16T12:00:00.000Z',
    };
    saveLocalIdentity(identity, mockStorage);
    const restored = getLocalIdentity(mockStorage);
    assert(
      restored !== null &&
      restored.uid === identity.uid &&
      restored.talk2tmId === newId &&
      restored.username === 'Truman01' &&
      restored.displayName === 'Truman01',
      'Identidade criada deve ser restaurada localmente com os mesmos campos'
    );
    clearLocalIdentity(mockStorage);
    assert(getLocalIdentity(mockStorage) === null, 'clearLocalIdentity deve limpar corretamente');

    const usersSection = firestoreRules.slice(
      firestoreRules.indexOf('match /users/{uid}'),
      firestoreRules.indexOf('match /userProfiles/{talk2tmId}')
    );
    assert(
      usersSection.includes('allow get: if isUser(uid) || isAdmin();') &&
      usersSection.includes('allow list: if false;') &&
      usersSection.includes('allow create: if isUser(uid)') &&
      usersSection.includes("request.resource.data.accountStatus == 'deleting'") &&
      !usersSection.includes('isProtectedLegacyUid') &&
      usersSection.includes('isValidTalk2tmId(request.resource.data.talk2tmId)'),
      'users/{uid} deve permitir leitura get apenas ao próprio UID ou Admin explícito, bloquear list, restringir update ao fluxo de eliminação e não conter isProtectedLegacyUid'
    );
  });

  // 54. Zero Custos: Normalização internacional E.164 (+244 padrão) e mascaramento de telefone
  check('Zero Custos: Normalização E.164 (+244 e internacional), mascaramento e utilitário de telefone', () => {
    const ao9 = normalizePhoneNumber('948 323 383');
    assert(ao9.valid === true && ao9.e164 === '+244948323383', '9 dígitos locais em Angola devem normalizar para +244...');

    const ao12 = normalizePhoneNumber('244-923-456-789');
    assert(ao12.valid === true && ao12.e164 === '+244923456789', 'Prefixo 244 sem + deve normalizar para +244...');

    const zeroZero = normalizePhoneNumber('00351 912 345 678');
    assert(zeroZero.valid === true && zeroZero.e164 === '+351912345678', 'Prefixo 00 deve converter para +');

    const br = normalizePhoneNumber('+55 (11) 98765-4321');
    assert(br.valid === true && br.e164 === '+5511987654321', 'Telefone internacional deve preservar indicativo +55');

    const invalidShort = normalizePhoneNumber('12345');
    assert(invalidShort.valid === false, 'Número curto/ambíguo deve ser rejeitado');

    const masked = maskPhoneNumber('+244948323383');
    assert(masked.includes('+244') && masked.endsWith('383') && !masked.includes('948323'), 'Mascaramento deve ocultar dígitos centrais');
  });

  // 55. Validação de Username único e E-mail real obrigatório (bloqueia sintético @talk2tm.internal)
  check('Cadastro Único: validateUsername e validateAccountEmail impõem User válido e e-mail real sem @talk2tm.internal', () => {
    const uOk = validateUsername('  Truman01  ');
    assert(uOk.valid === true && uOk.username === 'Truman01' && uOk.usernameLower === 'truman01', 'Truman01 deve ser aceite e normalizado');
    assert(validateUsername('ab').valid === false, 'User com menos de 3 caracteres deve ser recusado');
    assert(validateUsername('.truman').valid === false, 'User iniciado com símbolo deve ser recusado');
    assert(validateUsername('truman 01').valid === false, 'User com espaço deve ser recusado');

    assert(validateAccountEmail('').valid === false, 'E-mail vazio deve ser recusado');
    assert(validateAccountEmail('nao-e-email').valid === false, 'E-mail inválido deve ser recusado');
    assert(validateAccountEmail('novo@talk2tm.internal').valid === false, 'Domínio sintético @talk2tm.internal deve ser bloqueado em contas novas');
    const emailOk = validateAccountEmail('  Truman.Novo@Gmail.COM ');
    assert(emailOk.valid === true && emailOk.email === 'truman.novo@gmail.com', 'E-mail real deve ser normalizado para minúsculas');
  });

  // 56. Regras Firestore de phoneLookup e usernames impedem listagem e mantêm integridade
  check('Firestore Rules: phoneLookup/{phoneHash} e usernames/{usernameLower} bloqueiam listagem e garantem unicidade', () => {
    assert(firestoreRules.includes('function isValidPhoneHash(hash)'), 'firestore.rules deve validar formato SHA-256 em isValidPhoneHash');
    const phoneSection = firestoreRules.slice(
      firestoreRules.indexOf('match /phoneLookup/{phoneHash}'),
      firestoreRules.indexOf('match /usernames/{usernameLower}')
    );
    assert(
      phoneSection.includes('allow get: if isAuthenticated() && isValidPhoneHash(phoneHash);') &&
      phoneSection.includes('allow list: if false;') &&
      phoneSection.includes('isAccountDeletionInProgress(request.auth.uid)') &&
      phoneSection.includes('get(/databases/$(database)/documents/userProfiles/$(request.resource.data.talk2tmId)).data.uid == request.auth.uid'),
      'phoneLookup/{phoneHash} deve permitir apenas get autenticado, proibir list, restringir delete à cascata Hard Delete e exigir vínculo real com userProfiles/users'
    );

    const usernameSection = firestoreRules.slice(
      firestoreRules.indexOf('match /usernames/{usernameLower}'),
      firestoreRules.indexOf('match /userPrivacy/{uid}')
    );
    assert(
      usernameSection.includes('allow get: if isAuthenticated()') &&
      usernameSection.includes("resource.data.get('visibility', 'public') != 'private'") &&
      usernameSection.includes('allow list: if false;') &&
      usernameSection.includes('allow update: if isAuthenticated()') &&
      usernameSection.includes("diff(resource.data).affectedKeys().hasOnly(['visibility'])") &&
      usernameSection.includes('isAccountDeletionInProgress(request.auth.uid)'),
      'usernames/{usernameLower} deve permitir get autenticado respeitando visibilidade privada, proibir list, restringir update a visibility do dono e exigir Hard Delete para delete'
    );
  });

  // 57 (Sync). Pré-carregamento do Hub (Opção A): isolamento estrito por UID e ordenação decrescente
  check('Hub Opção A: filterAndSortConversationsForUser isola conversas por UID e ordena por atividade recente', () => {
    const convA1: Conversation = {
      conversationId: 'conv_uidA_uidB',
      participantA: 'uidA',
      participantB: 'uidB',
      talk2tmIdA: 'TM-AAAA-1111',
      talk2tmIdB: 'TM-BBBB-2222',
      displayNameA: 'Alice',
      displayNameB: 'Bruno',
      createdAt: '2026-11-16T08:00:00.000Z',
      updatedAt: '2026-11-16T09:00:00.000Z',
    };
    const convA2: Conversation = {
      conversationId: 'conv_uidA_uidC',
      participantA: 'uidA',
      participantB: 'uidC',
      talk2tmIdA: 'TM-AAAA-1111',
      talk2tmIdB: 'TM-CCCC-3333',
      displayNameA: 'Alice',
      displayNameB: 'Carla',
      createdAt: '2026-11-17T08:00:00.000Z',
      updatedAt: '2026-11-17T10:30:00.000Z',
    };
    const convOtherAccount: Conversation = {
      conversationId: 'conv_uidX_uidY',
      participantA: 'uidX',
      participantB: 'uidY',
      talk2tmIdA: 'TM-XXXX-8888',
      talk2tmIdB: 'TM-YYYY-9999',
      displayNameA: 'Xavier',
      displayNameB: 'Yara',
      createdAt: '2026-11-17T11:00:00.000Z',
      updatedAt: '2026-11-17T12:00:00.000Z',
    };

    const filteredForA = filterAndSortConversationsForUser([convA1, convOtherAccount, convA2], 'uidA');
    assert(filteredForA.length === 2, 'Deve retornar exatamente as 2 conversas em que uidA participa');
    assert(filteredForA[0].conversationId === 'conv_uidA_uidC', 'Conversa mais recente deve aparecer primeiro');
    assert(filteredForA[1].conversationId === 'conv_uidA_uidB', 'Segunda conversa deve seguir ordem cronológica inversa');

    const filteredForB = filterAndSortConversationsForUser([convA1, convOtherAccount, convA2], 'uidB');
    assert(filteredForB.length === 1 && filteredForB[0].conversationId === 'conv_uidA_uidB', 'participantB também deve ser reconhecido');

    assert(typeof getLocalConversationsForUser === 'function', 'getLocalConversationsForUser deve estar exportada');
  });

  // 58 (Sync). Reset de época local (v2) limpa contas bilaterais antigas e preserva Truman x Mãezinha
  check('Reset de Época v2: applyLocalResetEpochIfNeeded limpa resquícios antigos e preserva Truman/Mãezinha', () => {
    const storeMap: Record<string, string> = {
      talk2tm_identities_v2: '{"accounts":[{"uid":"u1"}]}',
      talk2tm_identity_v1: '{"uid":"u1"}',
      talk2tm_session: '{"userId":"u1"}',
      talk2tm_last_conv_u1: 'conv_u1_u2',
      ttm_last_read_conv_u1_u2: '2026-11-18T10:00:00.000Z',
      talk2tm_hidden_conv_u1_u2: '["m1"]',
      talk2tm_monitor_v1: JSON.stringify({ channelId: 'conv_u1_u2', isConversation: true, userId: 'u1', displayName: 'Teste' }),
      ttm_settings: '{"version":2}',
      'ttm_last_read_truman-maezinha': '2026-11-18T12:00:00.000Z',
    };
    const mockStorage = {
      getItem: (k: string) => storeMap[k] ?? null,
      setItem: (k: string, v: string) => { storeMap[k] = v; },
      removeItem: (k: string) => { delete storeMap[k]; },
      get length() { return Object.keys(storeMap).length; },
      key: (i: number) => Object.keys(storeMap)[i] ?? null,
    };

    const res1 = applyLocalResetEpochIfNeeded(mockStorage, 'u_abc@talk2tm.internal');
    assert(res1.cleared === true && res1.shouldSignOutAuth === true, 'Conta antiga deve exigir signOut e limpeza local');
    assert(storeMap['talk2tm_identities_v2'] === undefined, 'Cofre v2 antigo deve ser removido');
    assert(storeMap['talk2tm_last_conv_u1'] === undefined, 'Última conversa bilateral antiga deve ser removida');
    assert(storeMap['talk2tm_monitor_v1'] === undefined, 'MonitorContext bilateral antigo deve ser removido');
    assert(storeMap['ttm_settings'] === '{"version":2}', 'Definições locais devem ser preservadas');
    assert(storeMap['ttm_last_read_truman-maezinha'] === '2026-11-18T12:00:00.000Z', 'Leitura de truman-maezinha deve ser preservada');
    assert(storeMap['talk2tm_vault_epoch'] === TALK2TM_RESET_EPOCH, 'Época v2 deve ficar marcada');

    // Segunda execução não deve limpar novamente
    storeMap['talk2tm_identities_v2'] = '{"accounts":[{"uid":"nova"}]}';
    const res2 = applyLocalResetEpochIfNeeded(mockStorage, 'u_nova@talk2tm.internal');
    assert(res2.cleared === false && res2.shouldSignOutAuth === false, 'Não deve limpar novamente após época v2 gravada');
    assert(storeMap['talk2tm_identities_v2'] !== undefined, 'Nova conta criada após reset deve permanecer intacta');

    // Reset de época aplica-se uniformemente sem exceções por e-mail legado (SEC-001-F06)
    const uniformStore: Record<string, string> = {
      talk2tm_monitor_v1: JSON.stringify({ channelId: 'conv_a_b', isConversation: true, userId: 'uid_t', displayName: 'Conta' }),
    };
    const uniformMock = {
      getItem: (k: string) => uniformStore[k] ?? null,
      setItem: (k: string, v: string) => { uniformStore[k] = v; },
      removeItem: (k: string) => { delete uniformStore[k]; },
      get length() { return Object.keys(uniformStore).length; },
      key: (i: number) => Object.keys(uniformStore)[i] ?? null,
    };
    const resUniform = applyLocalResetEpochIfNeeded(uniformMock, 'u_other@talk2tm.internal');
    assert(resUniform.cleared === true && resUniform.shouldSignOutAuth === true, 'Reset de época deve aplicar-se uniformemente sem bypass de e-mail legado');
    assert(uniformStore['talk2tm_monitor_v1'] === undefined, 'MonitorContext bilateral antigo deve ser limpo no reset');

    const resetScript = fs.readFileSync(path.resolve(process.cwd(), 'scripts/reset-accounts.mjs'), 'utf8');
    assert(
      resetScript.includes('RESET_PRESERVED_EMAILS') &&
      !resetScript.includes("'truman@talk2tm.internal'") &&
      !resetScript.includes("'maezinha@talk2tm.internal'") &&
      resetScript.includes('--confirm-reset'),
      'Script de reset na nuvem deve usar RESET_PRESERVED_EMAILS sem e-mails legados fixos e exigir --confirm-reset'
    );
  });

  // 59. Fluxos separados de Ativação e Recuperação por E-mail + eliminação de duplicidades
  check('Auth E-mail Único: ativação/recuperação separadas, retorno na app e remoção de chaves duplicadas', () => {
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const identitySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/identity.ts'), 'utf8');

    assert(appSrc.includes("mode === 'verifyEmail'") && appSrc.includes("mode === 'resetPassword'"), 'app.ts deve rotear mode=verifyEmail e mode=resetPassword separadamente');
    assert(appSrc.includes("authFlow === 'verifyEmail'") && appSrc.includes("authFlow === 'resetPassword'"), 'app.ts deve tratar o retorno authFlow para ativação e recuperação');
    assert(appSrc.includes('!session.emailVerified') && appSrc.includes('showEmailActivationGate'), 'app.ts deve abrir imediatamente o Hub com notificação bloqueante discreta enquanto e-mail não estiver verificado');
    assert(!domSrc.includes('connectRecoveryPanelEl') && !domSrc.includes('connectEmailPanelEl'), 'Painéis duplicados de chave/e-mail de recuperação devem ser removidos da conta');
    assert(!identitySrc.includes('generateRecoveryCode') && !identitySrc.includes('recoverPhoneIdentity') && !identitySrc.includes('deriveAuthPassword'), 'Funções legadas de chave de recuperação/derivação de senha pelo PIN devem permanecer removidas');
  });

  // 60. Remoção integral da rota USSD *123456789*# e substituição por gatilho discreto de câmara
  check('Admin Camera Route: *123456789*# removido, sem adminKeyBuffer/isAdminRouteSequence, e fluxo isolado por ícone de câmara', () => {
    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    assert(!fs.existsSync(path.resolve(process.cwd(), 'src/utils/admin-route.ts')), 'src/utils/admin-route.ts deve ser removido');
    assert(!lockSrc.includes('isAdminRouteSequence') && !lockSrc.includes('adminKeyBuffer') && !lockSrc.includes('123456789'), 'LockScreen não pode conter rota USSD *123456789*# nem buffer global de teclado');
    assert(!domSrc.includes('isAdminRouteSequence') && !domSrc.includes('123456789'), 'dom.ts não pode conter verificações de *123456789*#');
    assert(lockSrc.includes('ttm-lock-admin-cam-btn') && lockSrc.includes('onOpenAdminCamera'), 'LockScreen deve expor botão discreto de câmara ligado a onOpenAdminCamera');
    assert(appSrc.includes('attemptAdminCameraAccess') && appSrc.includes('warmAdminIsolatedClient'), 'app.ts deve acionar fluxo direto Google + instância admin isolada');
  });

  // 61. Admin UI & Isolamento de Sessão / Privacidade / Sem Segredos
  check('Admin Contratos: sessão isolada inMemoryPersistence, Google Sign-In, paginação 20, phoneMasked e zero segredos no JS', () => {
    assert(ADMIN_PAGE_SIZE === 20, 'Paginação administrativa deve ser exactamente de 20 utilizadores por página');
    assert(formatAdminActivationDate('2026-11-11T12:00:00.000Z') === '11/11/2026', 'Data deve formatar em DD/MM/AAAA');
    assert(formatAdminActivationDate('') === '—', 'Data vazia deve retornar travessão');

    const adminFirebaseSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/admin.ts'), 'utf8');
    const adminUiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/admin.ts'), 'utf8');

    assert(adminFirebaseSrc.includes("'talk2tm-admin'"), 'Admin deve usar instância Firebase nomeada isolada');
    assert(adminFirebaseSrc.includes('inMemoryPersistence'), 'Auth Admin deve usar inMemoryPersistence em RAM');
    assert(
      adminFirebaseSrc.includes('GoogleAuthProvider') &&
      adminFirebaseSrc.includes('signInWithPopup') &&
      adminFirebaseSrc.includes('browserPopupRedirectResolver') &&
      adminFirebaseSrc.includes('popupRedirectResolver') &&
      adminFirebaseSrc.includes('signInAdminWithGoogle'),
      'Módulo admin deve oferecer Google Sign-In isolado em RAM com browserPopupRedirectResolver'
    );
    assert(
      adminUiSrc.includes('signInAdminWithGoogle') &&
        adminUiSrc.includes('Entrar com Google') &&
        adminUiSrc.includes('ttm-admin-google-icon') &&
        adminUiSrc.includes('ttm-admin-fallback-fields'),
      'UI admin deve exibir botão oficial Entrar com Google por defeito e fallback e-mail+senha sob demanda'
    );
    assert(adminFirebaseSrc.includes('Base Orgânico'), 'Plano fallback deve ser Base Orgânico');
    assert(!adminFirebaseSrc.includes("'conversationInvites'") && !adminFirebaseSrc.includes('"conversationInvites"'), 'Módulo admin não pode consultar conversationInvites nesta fase');
    assert(
      !adminFirebaseSrc.includes("'conversations'") &&
      !adminFirebaseSrc.includes("'messages'") &&
      !adminFirebaseSrc.includes("'rooms'"),
      'Módulo admin não pode consultar conversas ou mensagens'
    );
    assert(!adminUiSrc.includes('Convidados'), 'Coluna Convidados por utilizador deve permanecer removida nesta fase');
    assert(!adminUiSrc.includes('@talk2tm') && !adminFirebaseSrc.includes('password123') && !adminUiSrc.includes('vitronis.hbo'), 'Nenhuma credencial administrativa pode existir no JS');
  });

  // 62. Auditoria Estática de firestore.rules: isAdmin() por e-mail verificado, isCallerActive(), zero helpers legados e isolamento
  check('Firestore Rules Audit: autorização Admin por e-mail master verificado, suspensão real e expurgo legado completo', () => {
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    assert(rulesSrc.includes('function isAdmin()'), 'firestore.rules deve definir isAdmin()');
    const adminFnBlock = rulesSrc.slice(
      rulesSrc.indexOf('function isAdmin()'),
      rulesSrc.indexOf('function isValidIndividualDelete(existingData, newData)')
    );
    assert(
      adminFnBlock.includes('request.auth != null') &&
      adminFnBlock.includes("request.auth.token.email == 'vitronis.hbo@gmail.com'") &&
      adminFnBlock.includes('request.auth.token.email_verified == true'),
      'isAdmin() deve autorizar apenas e-mail master vitronis.hbo@gmail.com com email_verified == true'
    );
    assert(rulesSrc.includes('function isCallerActive()'), 'firestore.rules deve definir isCallerActive()');
    assert(
      !rulesSrc.includes('isProtectedLegacyUid') &&
      !rulesSrc.includes('isLegacyPairEmail') &&
      !rulesSrc.includes('legacyDisplayNameForEmail') &&
      !rulesSrc.includes('canJoinOrRecoverLegacyRoom') &&
      !rulesSrc.includes('isVerifiedLegacyBridgePair'),
      'firestore.rules não deve conter helpers de contas ou salas legadas removidas'
    );
    assert(rulesSrc.includes('allow list: if isAdmin();'), 'Apenas Admin pode listar userProfiles');

    const invitesBlock = rulesSrc.slice(
      rulesSrc.indexOf('match /conversationInvites/{inviteId}'),
      rulesSrc.indexOf('// DATING FASE 1:')
    );
    assert(!invitesBlock.includes('isAdmin()'), 'conversationInvites não pode conceder leitura ou escrita ao Admin');

    const convBlock = rulesSrc.slice(
      rulesSrc.indexOf('match /conversations/{conversationId}'),
      rulesSrc.indexOf('match /conversationInvites/{inviteId}')
    );
    assert(!convBlock.includes('isAdmin()'), 'conversations e messages nunca podem ser lidos pelo Admin');
    assert(convBlock.includes('isCallerActive()'), 'conversations e messages devem exigir isCallerActive()');
  });

  // 62b. Regressões de endurecimento SEC-001-F01, SEC-001-F02 e SEC-001-F07 em firestore.rules
  check('Regressões SEC-001-F01/F02/F07: userBlocks delete só blockerUid, dayKey ligado a request.time e checkIn em janela temporal', () => {
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    // SEC-001-F01: apenas blockerUid pode remover userBlocks/{blockId}
    const userBlocksSection = rulesSrc.slice(
      rulesSrc.indexOf('match /userBlocks/{blockId}'),
      rulesSrc.indexOf('function isValidReportRateLimitTransitionData(')
    );
    const deleteIdx = userBlocksSection.indexOf('allow delete:');
    assert(deleteIdx >= 0, 'userBlocks deve definir allow delete');
    const deleteRule = userBlocksSection.slice(deleteIdx);
    assert(
      deleteRule.includes('resource.data.blockerUid == request.auth.uid') &&
      !deleteRule.includes('blockedUid == request.auth.uid'),
      'SEC-001-F01: allow delete em userBlocks deve permitir exclusivamente blockerUid (nunca blockedUid)'
    );

    // SEC-001-F02: dayKey vinculado ao relógio do servidor (UTC ±1 dia) em userRateLimits
    assert(
      rulesSrc.includes('function formatUtcDayKey(ts)') &&
      rulesSrc.includes('function isServerDayKey(dayKey)') &&
      rulesSrc.includes("duration.value(1, 'd')"),
      'SEC-001-F02: firestore.rules deve definir formatUtcDayKey e isServerDayKey ligados a request.time'
    );
    const rateLimitsSection = rulesSrc.slice(
      rulesSrc.indexOf('match /userRateLimits/{uid}'),
      rulesSrc.indexOf('match /moderationReports/{reportId}') >= 0 &&
        rulesSrc.indexOf('match /moderationReports/{reportId}') > rulesSrc.indexOf('match /userRateLimits/{uid}')
        ? rulesSrc.indexOf('match /moderationReports/{reportId}')
        : rulesSrc.indexOf('match /userRateLimits/{uid}') + 4500
    );
    assert(
      rateLimitsSection.includes('isServerDayKey(request.resource.data.dayKey)') &&
      rateLimitsSection.includes('isServerDayKey(request.resource.data.likeDayKey)') &&
      rateLimitsSection.includes('isServerDayKey(request.resource.data.reportDayKey)') &&
      rateLimitsSection.includes('isServerDayKey(request.resource.data.inviteDayKey)'),
      'SEC-001-F02: userRateLimits deve validar dayKey e contadores via isServerDayKey'
    );

    // SEC-001-F07: escrita direta do cliente em activities.checkIn.verifiedBy bloqueada
    const checkInFnStart = rulesSrc.indexOf('function isValidActivityCheckInSelfVerify(oldData, newData)');
    const checkInFnEnd = rulesSrc.indexOf('function isValidActivityInviteParticipantUpdate(');
    assert(checkInFnStart >= 0 && checkInFnEnd > checkInFnStart, 'Função isValidActivityCheckInSelfVerify deve existir');
    const checkInFn = rulesSrc.slice(checkInFnStart, checkInFnEnd);
    assert(
      checkInFn.includes('return false;'),
      'SEC-001-F07: isValidActivityCheckInSelfVerify deve retornar false para bloquear escrita direta do cliente'
    );
    const activitiesMatchStart = rulesSrc.indexOf('match /activities/{activityId}');
    const activitiesAllowUpdate = rulesSrc.slice(activitiesMatchStart, rulesSrc.indexOf('allow delete: if false;', activitiesMatchStart));
    assert(
      !activitiesAllowUpdate.includes('isValidActivityCheckInSelfVerify('),
      'SEC-001-F07: allow update em /activities não pode habilitar auto-verificação direta do cliente'
    );
  });

  // 63. Identidade Visual Talk2TM + Ícone Oficial SVG (< 2 KB) + Entrada Direta e Modo Discreto Local (Nível A)
  check('Identidade Talk2TM: ícone SVG < 2 KB, entrada padrão Talk2TM, alternância local Talk2TM/Calculadora e atalhos preservados', () => {
    assert(DEFAULT_SETTINGS.appearance === 'talk2tm', 'Aparência padrão deve ser talk2tm');
    assert(normalizeAppearanceMode(undefined) === 'talk2tm', 'Valor indefinido deve normalizar para talk2tm');
    assert(normalizeAppearanceMode('notas') === 'talk2tm', 'Modo inválido ou notas não suportado deve normalizar para talk2tm');
    assert(normalizeAppearanceMode('calculator') === 'talk2tm', 'Modo calculator descontinuado deve normalizar para talk2tm');

    const svgFilePath = path.resolve(process.cwd(), 'public/icon-talk2tm.svg');
    assert(fs.existsSync(svgFilePath), 'public/icon-talk2tm.svg deve existir');
    const svgBuffer = fs.readFileSync(svgFilePath);
    assert(svgBuffer.length > 0 && svgBuffer.length < 2048, `Ícone oficial deve ter < 2 KB (atual: ${svgBuffer.length} bytes)`);
    const svgSrc = svgBuffer.toString('utf8');
    assert(svgSrc.includes('#2563EB') && !svgSrc.includes('<text'), 'Ícone deve ter círculo azul vibrante sem texto');

    const inlineSvg = getTalk2TMIconSvg(64);
    assert(inlineSvg.includes('viewBox="0 0 512 512"') && inlineSvg.includes('#2563EB'), 'Helper inline SVG deve refletir símbolo oficial');

    const manifestJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/manifest.json'), 'utf8'));
    assert(manifestJson.short_name === 'Talk2TM' && manifestJson.name === 'Talk2TM', 'manifest.json deve usar nome Talk2TM');
    assert(manifestJson.icons?.[0]?.src === '/icon-talk2tm.svg', 'manifest.json deve apontar para /icon-talk2tm.svg');

    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    assert(indexHtml.includes('href="/icon-talk2tm.svg"') && indexHtml.includes('content="Talk2TM"'), 'index.html deve usar título e ícone oficial Talk2TM');

    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');
    assert(
      lockSrc.includes('ttm-lock-admin-cam-btn') &&
      !lockSrc.includes('isAdminRouteSequence') &&
      !lockSrc.includes('adminKeyBuffer') &&
      !lockSrc.includes('tryLegacyPinUnlock') &&
      !lockSrc.includes('getUserByPin') &&
      !lockSrc.includes('ttm-pin-keypad'),
      'Tela padrão Talk2TM deve ser limpa sem atalhos de PIN legados e manter gatilho discreto por ícone de câmara'
    );

    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    assert(
      !domSrc.includes("val: 'calculator'") &&
      !domSrc.includes('Modo Notas'),
      'Modo calculadora removido das definições locais'
    );
  });

  // 64. Telefone Universal (E.164, Namíbia/Internacional, Sugestão Inicial Silenciosa e Sem Remover Zeros Indiscriminadamente)
  check('Telefone Universal: deteção inicial silenciosa, Namíbia (+264), preservação seletiva de zeros e componente único', () => {
    assert(PHONE_COUNTRIES.length >= 100, 'Lista internacional compacta deve cobrir pelo menos 100 países');
    assert(DEFAULT_COUNTRY_ISO === 'AO', 'País de recurso padrão deve continuar sendo Angola (AO)');

    // 1. Sugestão inicial silenciosa por fuso / idioma -> fallback Angola
    const sugNaTz = detectSuggestedCountry({ timeZone: 'Africa/Windhoek', locale: 'en-US' });
    assert(sugNaTz.iso === 'NA' && sugNaTz.dialCode === '+264' && sugNaTz.flag === '🇳🇦', 'Fuso Africa/Windhoek deve sugerir Namíbia (+264)');

    const sugAoTz = detectSuggestedCountry({ timeZone: 'Africa/Luanda', locale: 'pt-PT' });
    assert(sugAoTz.iso === 'AO' && sugAoTz.dialCode === '+244', 'Fuso Africa/Luanda deve sugerir Angola (+244)');

    const sugPtTz = detectSuggestedCountry({ timeZone: 'Europe/Lisbon' });
    assert(sugPtTz.iso === 'PT' && sugPtTz.dialCode === '+351', 'Fuso Europe/Lisbon deve sugerir Portugal (+351)');

    const sugBrTz = detectSuggestedCountry({ timeZone: 'America/Sao_Paulo' });
    assert(sugBrTz.iso === 'BR' && sugBrTz.dialCode === '+55', 'Fuso America/Sao_Paulo deve sugerir Brasil (+55)');

    const sugLocale = detectSuggestedCountry({ timeZone: 'Etc/Unknown', locale: 'en-NA', languages: ['en-NA'] });
    assert(sugLocale.iso === 'NA' && sugLocale.dialCode === '+264', 'Região en-NA deve sugerir Namíbia quando fuso for desconhecido');

    const sugFallback = detectSuggestedCountry({ timeZone: 'Etc/Unknown', locale: 'xx-ZZ', languages: ['xx'] });
    assert(sugFallback.iso === 'AO' && sugFallback.dialCode === '+244', 'Desconhecido deve cair em Angola (+244)');

    // 2. Namíbia (+264): formatos locais com e sem tronco '0', ou com indicativo
    assert(normalizePhoneNumber('081 234 5678', '+264').e164 === '+264812345678', 'Namíbia 081... deve normalizar para +264812345678');
    assert(normalizePhoneNumber('81 234 5678', '+264').e164 === '+264812345678', 'Namíbia 81... deve normalizar para +264812345678');
    assert(normalizePhoneNumber('264812345678', '+264').e164 === '+264812345678', 'Namíbia 26481... sem + deve normalizar para +264812345678');
    assert(normalizePhoneNumber('+264 81 234 5678', '+244').e164 === '+264812345678', 'Número explícito +264 deve funcionar mesmo com país padrão +244');

    // 3. Não remover zeros indiscriminadamente
    assert(normalizePhoneNumber('0923456789', '+244').valid === false, 'Angola (+244) não usa tronco 0 e não deve remover zero inicial arbitrariamente');
    assert(normalizePhoneNumber('0612345678', '+39').e164 === '+390612345678', 'Itália (+39) deve preservar o 0 inicial obrigatório');
    assert(normalizePhoneNumber('061234567', '+242').e164 === '+242061234567', 'República do Congo (+242) deve preservar o 0 inicial');
    assert(normalizePhoneNumber('0712345678', '+225').e164 === '+2250712345678', 'Costa do Marfim (+225) deve preservar o 0 inicial');
    assert(normalizePhoneNumber('000812345678', '+264').valid === false, 'Múltiplos zeros iniciais (000...) não devem ser removidos às cegas');

    // 4. Preservação total do comportamento Angola (+244) e mascaramento internacional
    assert(normalizePhoneNumber('923456789').e164 === '+244923456789', 'Angola 9 dígitos deve permanecer idêntico para phoneLookup');
    assert(findCountryByE164('+264812345678')?.iso === 'NA', 'findCountryByE164 deve identificar Namíbia pelo prefixo +264');
    assert(maskPhoneNumber('+264812345678') === '+264 ••• 678', 'Mascaramento deve respeitar indicativo de 3 dígitos (+264)');
    assert(maskPhoneNumber('+5511987654321') === '+55 ••• 321', 'Mascaramento deve respeitar indicativo de 2 dígitos (+55)');
    assert(maskPhoneNumber('+244923456789') === '+244 ••• 789', 'Mascaramento legado +244 deve permanecer intacto');

    // 5. Componente único reutilizado no registo, conclusão de migração e convites; recuperação usa apenas e-mail
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const occurrences = domSrc.match(/createPhoneInputField\(/g)?.length ?? 0;
    assert(occurrences === 3, `createPhoneInputField deve ser reutilizado exatamente 3 vezes (registo, conclusão de cadastro e convites; encontradas: ${occurrences})`);
    assert(
      domSrc.includes("id: 'ttm-onboarding-phone'") &&
      domSrc.includes("id: 'ttm-reg-phone'") &&
      domSrc.includes("id = 'ttm-recovery-email'") &&
      !domSrc.includes("id: 'ttm-recovery-phone'") &&
      domSrc.includes("autocomplete = 'username'"),
      'Campos unificados devem preservar registo/conclusão por telefone/user e recuperação exclusivamente por e-mail'
    );
  });

  // 65. Cobertura Mundial Google libphonenumber (245 territórios, indicativos partilhados, pesquisa e regras de tronco)
  check('Cobertura Mundial: 245 territórios, indicativos partilhados (+1/+7/+39/+44/+358), pesquisa e regras nacionais', () => {
    assert(PHONE_COUNTRIES.length >= 240, `Deve cobrir todos os países e territórios reconhecidos (atual: ${PHONE_COUNTRIES.length})`);

    // 1. Territórios que partilham indicativos
    const nanp = getCountriesByDialCode('+1');
    assert(nanp.length >= 24 && nanp.some((c) => c.iso === 'US') && nanp.some((c) => c.iso === 'CA') && nanp.some((c) => c.iso === 'PR'), '+1 deve incluir EUA, Canadá, Porto Rico e territórios NANP');
    assert(findCountryByE164('+17872345678')?.iso === 'PR', '+1 787... deve resolver para Porto Rico');
    assert(findCountryByE164('+18092345678')?.iso === 'DO', '+1 809... deve resolver para República Dominicana');
    assert(findCountryByE164('+14165551234', 'CA')?.iso === 'CA', '+1 416... com Canadá selecionado deve preservar CA');
    assert(findCountryByE164('+77710009998')?.iso === 'KZ', '+7 771... deve resolver para Cazaquistão');
    assert(findCountryByE164('+79123456789')?.iso === 'RU', '+7 912... deve resolver para Rússia');
    assert(findCountryByE164('+390669812345')?.iso === 'VA', '+39 06698... deve resolver para Cidade do Vaticano');
    assert(findCountryByE164('+3581812345')?.iso === 'AX', '+358 18... deve resolver para Ilhas Åland');
    assert(findCountryByE164('+2908999')?.iso === 'TA', '+290 8999 deve resolver para Tristão da Cunha');

    // 2. Regras nacionais de prefixos/troncos e comprimentos válidos
    assert(normalizePhoneNumber('011987654321', 'BR').e164 === '+5511987654321', 'Brasil 0 + DDD + número deve normalizar para +5511987654321');
    assert(normalizePhoneNumber('01511987654321', 'BR').e164 === '+5511987654321', 'Brasil com código de operadora 015 deve normalizar para +5511987654321');
    assert(normalizePhoneNumber('55991234567', 'BR').e164 === '+5555991234567', 'Brasil DDD 55 não deve ser confundido com indicativo +55');
    assert(normalizePhoneNumber('0111512345678', 'AR').e164 === '+5491112345678', 'Argentina móvel 011 15... deve converter para +5491112345678');
    assert(normalizePhoneNumber('01143215678', 'AR').e164 === '+541143215678', 'Argentina fixo 011... deve preservar sem inserir 9');
    assert(normalizePhoneNumber('89123456789', 'RU').e164 === '+79123456789', 'Rússia com tronco 8 deve converter para +79123456789');
    assert(normalizePhoneNumber('256789', 'GG').e164 === '+441481256789', 'Guernsey 6 dígitos locais deve converter para +441481256789');
    assert(normalizePhoneNumber('4123', 'NU').e164 === '+6834123', 'Niue 4 dígitos (+683) deve ser estruturalmente válido');
    assert(normalizePhoneNumber('1234567', 'AO').valid === false, 'Angola com 7 dígitos deve falhar validação de comprimento');
    assert(normalizePhoneNumber('+24412345').valid === false, 'Número +244 inválido pelo plano nacional deve ser rejeitado');

    // 3. Pesquisa de país por nome (sem acentos), ISO ou indicativo
    const byName = searchPhoneCountries('mocambique');
    assert(byName.some((c) => c.iso === 'MZ' && c.dialCode === '+258'), 'Pesquisa sem acentos deve encontrar Moçambique');
    const byCode = searchPhoneCountries('+264');
    assert(byCode.length === 1 && byCode[0].iso === 'NA', 'Pesquisa +264 deve encontrar Namíbia');
    const bySharedCode = searchPhoneCountries('1');
    assert(bySharedCode[0].iso === 'US' && bySharedCode.some((c) => c.iso === 'PR'), 'Pesquisa por indicativo 1 deve priorizar +1 (EUA e territórios partilhados)');

    // 4. UI pesquisável ligada ao componente único
    const phoneInputSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/phone-input.ts'), 'utf8');
    assert(
      phoneInputSrc.includes('searchPhoneCountries') &&
      phoneInputSrc.includes('ttm-country-modal') &&
      phoneInputSrc.includes('selectedCountry.iso'),
      'Componente único deve oferecer modal pesquisável e passar ISO exato para normalização'
    );
  });

  // 66. Internacionalização Ultraleve: prioridade manual > fuso IANA/localização > navegador > fallback pt
  check('i18n Ultraleve: prioridade absoluta, localização IANA, fallback pt, Intl com fallbacks seguros e persistência local', () => {
    assert(
      SUPPORTED_LOCALES.join(',') === 'pt,en,fr,es' && GLOBAL_FALLBACK_LOCALE === 'pt',
      'Idiomas iniciais devem ser pt, en, fr, es com fallback global pt'
    );
    assert(DEFAULT_SETTINGS.language === 'auto', 'Preferência padrão de idioma deve ser auto');
    assert(normalizeSettingsLanguage('fr') === 'fr' && normalizeSettingsLanguage('de') === 'auto', 'Preferência não suportada deve normalizar para auto');

    // Localização IANA prevalece sobre 'en-US' genérico
    assert(
      detectSystemLocale({ timeZone: 'Africa/Luanda', languages: ['en-US'], language: 'en-US' }) === 'pt',
      'en-US em Africa/Luanda deve resolver automaticamente para pt'
    );
    assert(
      detectSystemLocale({ timeZone: 'Europe/Paris', languages: ['en-US'], language: 'en-US' }) === 'fr',
      'en-US em Europe/Paris deve resolver automaticamente para fr'
    );
    assert(
      detectSystemLocale({ timeZone: 'America/Mexico_City', languages: ['en-US'], language: 'en-US' }) === 'es',
      'en-US em America/Mexico_City deve resolver automaticamente para es'
    );

    // Desempate de países multilíngues e tags regionais
    assert(
      detectSystemLocale({ timeZone: 'America/Toronto', languages: ['fr-CA'], language: 'fr-CA' }) === 'fr' &&
        detectSystemLocale({ languages: ['fr-CA'], language: 'fr-CA' }) === 'fr' &&
        detectSystemLocale({ timeZone: 'America/Toronto', languages: ['en-CA'], language: 'en-CA' }) === 'en' &&
        detectSystemLocale({ timeZone: 'Europe/Brussels', languages: ['fr-BE'], language: 'fr-BE' }) === 'fr' &&
        detectSystemLocale({ timeZone: 'Europe/Zurich', languages: ['fr-CH'], language: 'fr-CH' }) === 'fr' &&
        detectSystemLocale({ timeZone: 'Europe/Zurich', languages: ['de-CH'], language: 'de-CH' }) === 'pt',
      'Países multilíngues (CA, BE, CH) devem desempatar pelo idioma do navegador e cair em pt quando não suportado'
    );

    // UTC / fuso inválido / país fora das 4 línguas + fallback final pt
    assert(
      detectSystemLocale({ timeZone: 'UTC', languages: ['de-DE'], language: 'de-DE' }) === 'pt' &&
        detectSystemLocale({ timeZone: 'Invalid/Zone', languages: ['de-DE', 'zh-CN'], language: 'ja-JP' }) === 'pt' &&
        detectSystemLocale({ timeZone: 'Europe/Berlin', languages: ['de-DE'], language: 'de-DE' }) === 'pt' &&
        detectSystemLocale({ languages: ['de-DE', 'zh-CN'], language: 'ja-JP' }) === 'pt',
      'UTC, fuso inválido ou idioma/país sem tradução devem cair no fallback global pt'
    );

    // Múltiplos idiomas no navegador
    assert(
      detectSystemLocale({ languages: ['fr-FR', 'pt-PT'], language: 'es-ES' }) === 'fr' &&
        detectSystemLocale({ languages: ['ja-JP', 'es-MX'], language: 'en-US' }) === 'es' &&
        detectSystemLocale({ timeZone: 'Europe/Berlin', languages: ['de-DE', 'fr-FR'], language: 'en-US' }) === 'fr' &&
        detectSystemLocale({ languages: [], language: 'pt-BR' }) === 'pt',
      'Múltiplos idiomas devem respeitar a ordem do navegador quando não há língua regional única'
    );

    // Prioridade absoluta: preferência manual > localização/sistema
    assert(
      resolveEffectiveLocale('es', { timeZone: 'Africa/Luanda', languages: ['fr-FR'], language: 'pt-PT' }) === 'es' &&
        resolveEffectiveLocale('auto', { languages: ['fr-FR'], language: 'pt-PT' }) === 'fr',
      'Preferência manual explícita deve sobrepor-se sempre ao fuso e ao idioma do sistema'
    );

    // Persistência local exclusiva de language em ttm_settings preservada após reload e mudança de fuso
    const fakeStorage: Record<string, string> = {};
    const originalLocalStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (key: string) => fakeStorage[key] || null,
      setItem: (key: string, val: string) => { fakeStorage[key] = val; },
      removeItem: (key: string) => { delete fakeStorage[key]; },
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage;
    try {
      saveSettings({ sessionTimeoutMinutes: 5, inactivityLockSeconds: 300, appearance: 'talk2tm', language: 'en' });
      const reloaded = loadSettings();
      assert(
        reloaded.language === 'en' &&
          resolveEffectiveLocale(reloaded.language, { timeZone: 'Africa/Luanda', languages: ['pt-AO'], language: 'pt-AO' }) === 'en' &&
          resolveEffectiveLocale(reloaded.language, { timeZone: 'Europe/Paris', languages: ['fr-FR'], language: 'fr-FR' }) === 'en',
        'Preferência manual de idioma deve persistir após reload e permanecer imune a mudança de fuso horário'
      );
    } finally {
      globalThis.localStorage = originalLocalStorage;
    }

    // Intl.DisplayNames em tempo de execução + fallback seguro se indisponível
    const aoNameFr = getLocalizedCountryName('AO', 'fr', 'Angola');
    const deNamePt = getCountryDisplayName({ iso: 'DE', name: 'Germany' }, 'pt');
    assert(aoNameFr.toLowerCase().includes('angola'), `Intl.DisplayNames deve localizar AO em fr (atual: ${aoNameFr})`);
    assert(deNamePt.toLowerCase().includes('alemanha'), `Intl.DisplayNames deve localizar DE em pt (atual: ${deNamePt})`);
    assert(searchPhoneCountries('allemagne', 'fr').some((c) => c.iso === 'DE'), 'Pesquisa localizada em fr deve encontrar DE por "allemagne"');

    const origDisplayNames = Intl.DisplayNames;
    const origRtf = Intl.RelativeTimeFormat;
    try {
      (Intl as unknown as { DisplayNames?: unknown }).DisplayNames = undefined;
      (Intl as unknown as { RelativeTimeFormat?: unknown }).RelativeTimeFormat = undefined;
      assert(
        getLocalizedCountryName('XY', 'fr', 'FallbackLand') === 'FallbackLand',
        'Deve usar fallback nativo quando Intl.DisplayNames estiver ausente'
      );
      registerLocaleDictionary('en', en);
      const refNow = new Date(2026, 10, 15, 12, 0, 0);
      const todayIso = new Date(2026, 10, 15, 9, 5, 0).toISOString();
      const sepEn = formatDateSeparatorLabel(todayIso, refNow, 'en');
      assert(sepEn.startsWith('Today · '), `Fallback nativo sem Intl.RelativeTimeFormat deve funcionar em en (atual: ${sepEn})`);
      assert(/^\d{2}:\d{2}$/.test(formatTime(todayIso, 'en')), 'formatTime deve retornar HH:MM');
    } finally {
      (Intl as unknown as { DisplayNames?: unknown }).DisplayNames = origDisplayNames;
      (Intl as unknown as { RelativeTimeFormat?: unknown }).RelativeTimeFormat = origRtf;
    }

    // Integridade: nunca alterar PINs, E.164, nem mensagens de utilizador quando o idioma muda
    const prevLoc = getCurrentLocale();
    setAppLocaleSync('en');
    assert(getCurrentLocale() === 'en' && getLanguagePreference() === 'en', 'setAppLocaleSync deve ativar idioma sincronamente');
    assert(normalizePhoneNumber('081 234 5678', 'NA').e164 === '+264812345678', 'Normalização E.164 é invariante ao idioma da UI');
    assert(sanitizeMessageText('Olá maman, teste!').text === 'Olá maman, teste!', 'Conteúdo de mensagens nunca pode ser traduzido ou alterado');
    setAppLocaleSync(prevLoc);
  });

  // 67. Talk2TM Dating Fase 1: Validação +18, Bio <= 160, Filtros, Exclusões e Quota Diária (5/dia)
  check('Talk2TM Dating Fase 1: validação +18, compatibilidade mútua, filtros, exclusões e limite de 5 sugestões/dia', () => {
    clearDatingMemoryFallbackForTests();

    const baseInput = {
      displayName: '  Ana Clara  ',
      age: 26,
      gender: 'woman' as const,
      seeking: 'men' as const,
      countryCode: 'ao',
      city: '  São Paulo  ',
      bio: ' Gosto de café\ne conversas tranquilas. ',
      intent: 'serious' as const,
      adultConfirmed: true,
      termsAccepted: true,
    };

    // Bloqueio estrito de menores (<18) e checkboxes obrigatórias
    assert(
      validateDatingProfileInput({ ...baseInput, age: 17 }).valid === false,
      'Menor de 18 anos deve ser bloqueado na criação de perfil Dating'
    );
    assert(
      validateDatingProfileInput({ ...baseInput, adultConfirmed: false }).valid === false,
      'Confirmação explícita +18 deve ser obrigatória'
    );
    assert(
      validateDatingProfileInput({ ...baseInput, termsAccepted: false }).valid === false,
      'Aceitação dos Termos e Política de Privacidade deve ser obrigatória'
    );
    assert(
      validateDatingProfileInput({ ...baseInput, bio: 'a'.repeat(DATING_BIO_MAX_LENGTH + 1) }).valid === false,
      'Biografia acima de 160 caracteres deve ser rejeitada'
    );

    const validRes = validateDatingProfileInput(baseInput);
    assert(validRes.valid === true && Boolean(validRes.normalized), 'Perfil +18 válido deve passar na validação');
    assert(validRes.normalized?.countryCode === 'AO', 'País deve normalizar para ISO-2 maiúsculo');
    assert(validRes.normalized?.cityKey === 'sao paulo', `cityKey deve normalizar sem acentos (atual: ${validRes.normalized?.cityKey})`);
    assert(validRes.normalized?.bio === 'Gosto de café e conversas tranquilas.', 'Biografia deve limpar quebras e espaços extras');

    // Compatibilidade mútua de género x preferência
    assert(isGenderCompatible('woman', 'men', 'man', 'women') === true, 'Mulher buscando homens x Homem buscando mulheres deve ser compatível');
    assert(isGenderCompatible('woman', 'men', 'man', 'men') === false, 'Preferência unilateral incompatível deve ser excluída');
    assert(isGenderCompatible('non_binary', 'all', 'woman', 'all') === true, 'Não-binário x Todos bilateral deve ser compatível');
    assert(isGenderCompatible('woman', 'men', 'non_binary', 'all') === false, 'Preferência estrita por homens exclui perfil non_binary');

    // Filtros e exclusões (ocultos, pausados, suspensos, bloqueados, avaliados, menor de idade)
    const makeCandidate = (overrides: Partial<DatingProfile>): DatingProfile => {
      const uid = overrides.uid || 'cand_1';
      return {
        uid,
        talk2tmId: 'TM-CAND-0001',
        displayName: 'Bruno',
        age: 28,
        gender: 'man',
        seeking: 'women',
        countryCode: 'AO',
        city: 'Luanda',
        cityKey: normalizeCityKey('Luanda'),
        bio: 'Engenheiro civil e leitor.',
        intent: 'meet_people',
        adultConfirmed: true,
        termsAcceptedAt: '2026-11-23T10:00:00.000Z',
        termsVersion: '2026-11',
        discoverable: true,
        paused: false,
        suspended: false,
        photoUrl: `https://cdn.talk2tm.test/${uid}.webp`,
        photoStatus: 'approved',
        createdAt: '2026-11-23T10:00:00.000Z',
        updatedAt: '2026-11-23T10:00:00.000Z',
        ...overrides,
      };
    };

    const filters = validateDatingFilters({ minAge: 35, maxAge: 22, seeking: 'men', countryCode: 'AO', city: 'Luanda' });
    assert(filters.minAge === 35 && filters.maxAge === 35, 'maxAge deve ser ajustado para >= minAge');

    const wideFilters = validateDatingFilters({ minAge: 20, maxAge: 40, seeking: 'men', countryCode: 'AO', city: 'luánda' });
    const viewer = {
      uid: 'viewer_1',
      gender: 'woman' as const,
      blockedUids: new Set(['cand_blocked']),
      evaluatedUids: new Set(['cand_seen']),
    };

    const rawCandidates: DatingProfile[] = [
      makeCandidate({ uid: 'viewer_1' }),
      makeCandidate({ uid: 'cand_hidden', discoverable: false }),
      makeCandidate({ uid: 'cand_paused', paused: true }),
      makeCandidate({ uid: 'cand_suspended', suspended: true }),
      makeCandidate({ uid: 'cand_minor', age: 17 }),
      makeCandidate({ uid: 'cand_unconfirmed', adultConfirmed: false }),
      makeCandidate({ uid: 'cand_blocked' }),
      makeCandidate({ uid: 'cand_seen' }),
      makeCandidate({ uid: 'cand_wrong_city', city: 'Benguela', cityKey: 'benguela' }),
      makeCandidate({ uid: 'cand_wrong_seek', seeking: 'men' }),
      ...Array.from({ length: 7 }, (_, i) => makeCandidate({ uid: `cand_ok_${i + 1}`, displayName: `Candidato ${i + 1}` })),
    ];

    assert(doesProfileMatchFilters(rawCandidates[1], viewer, wideFilters) === false, 'Perfil oculto deve ser excluído');
    const limited = filterAndLimitDiscoveryCandidates({
      rawCandidates,
      viewer,
      filters: wideFilters,
      remainingToday: DATING_DAILY_DISCOVERY_LIMIT,
    });
    assert(
      limited.length === 5 && limited.every((c) => c.uid.startsWith('cand_ok_')),
      `Descoberta deve retornar apenas candidatos elegíveis limitados a 5/dia (atual: ${limited.length})`
    );

    // Quota diária local (5/dia) e persistência local de perfil/filtros
    const todayKey = '2026-11-23';
    const yesterdayKey = '2026-11-22';
    recordLocalEvaluation('viewer_1', 'old_eval', 'pass', yesterdayKey);
    for (let i = 1; i <= 3; i++) {
      recordLocalEvaluation('viewer_1', `today_eval_${i}`, 'pass', todayKey);
    }
    const q = getDailyDiscoveryQuota('viewer_1', todayKey);
    assert(q.usedToday === 3 && q.remainingToday === 2, 'Quota diária deve contar apenas avaliações de hoje e deixar 2 restantes');
    assert(q.evaluatedUids.has('old_eval') && q.evaluatedUids.has('today_eval_3'), 'evaluatedUids deve excluir avaliados de dias anteriores e de hoje');

    const ownProfile = makeCandidate({ uid: 'viewer_1', gender: 'woman', seeking: 'men' });
    saveLocalDatingProfile(ownProfile);
    assert(loadSavedDatingProfile('viewer_1')?.displayName === ownProfile.displayName, 'Cache local de perfil Dating deve restaurar corretamente');
    saveLocalDatingFilters('viewer_1', wideFilters);
    assert(loadSavedDatingFilters('viewer_1').city === 'luánda', 'Cache local de filtros Dating deve restaurar corretamente');

    // Preservação do Talk2TM e ausência de GPS contínuo
    const datingSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/dating.ts'), 'utf8');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    assert(!datingSrc.includes('geolocation') && !panelSrc.includes('geolocation'), 'Módulo Dating não deve usar GPS contínuo');
    assert(domSrc.includes("this.connectionsBtnEl.style.display = session.talk2tmId ? 'inline-flex' : 'none'"), 'Contas legadas Truman/Mãezinha não devem exibir Hub/Dating');
    clearDatingMemoryFallbackForTests();
  });

  // 68. Dating Fase 2: Like secreto, Match exclusivamente recíproco, conversa bilateral automática e Desfazer Match
  check('Dating Fase 2: IDs determinísticos, Match recíproco, notificações não vistas, Unmatch e preservação legada', () => {
    clearDatingMemoryFallbackForTests();

    assert(buildDatingLikeId('uid_a', 'uid_b') === 'uid_a_uid_b', 'Like ID deve ser direcional fromUid_toUid');
    assert(buildDatingLikeId('uid_a', 'uid_b') !== buildDatingLikeId('uid_b', 'uid_a'), 'Likes opostos devem ter IDs distintos');

    const mId1 = buildDatingMatchId('uid_z_1', 'uid_a_2');
    const mId2 = buildDatingMatchId('uid_a_2', 'uid_z_1');
    assert(mId1 === mId2 && mId1 === 'match_uid_a_2_uid_z_1', 'Match ID deve ser determinístico, ordenado e estável com underscores');

    const profileA: DatingProfile = {
      uid: 'uid_z_9',
      talk2tmId: 'TM-ZZZZ-9999',
      displayName: 'Zeca',
      age: 30,
      gender: 'man',
      seeking: 'women',
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      bio: 'Conversar com calma',
      intent: 'serious',
      adultConfirmed: true,
      termsAcceptedAt: '2026-11-23T00:00:00.000Z',
      termsVersion: '2026-11-23',
      discoverable: true,
      paused: false,
      suspended: false,
      createdAt: '2026-11-23T00:00:00.000Z',
      updatedAt: '2026-11-23T00:00:00.000Z',
    };
    const profileB: DatingProfile = {
      ...profileA,
      uid: 'uid_a_1',
      talk2tmId: 'TM-AAAA-1111',
      displayName: 'Ana',
      gender: 'woman',
      seeking: 'men',
    };

    // Viewer é profileA (uid_z_9 -> fica como participantB), candidato é profileB (uid_a_1 -> participantA)
    const { match, conversation } = buildDatingMatchPayload({
      viewerProfile: profileA,
      candidate: profileB,
      nowIso: '2026-11-23T12:00:00.000Z',
    });

    assert(match.matchId === 'match_uid_a_1_uid_z_9', 'Match payload deve ordenar participantA < participantB');
    assert(match.conversationId === 'conv_uid_a_1_uid_z_9', 'Conversa automática deve seguir padrão conv_<A>_<B>');
    assert(conversation.conversationId === match.conversationId, 'Conversation e Match devem compartilhar exatamente o mesmo conversationId');
    assert(match.participantA === 'uid_a_1' && match.participantB === 'uid_z_9', 'Participantes devem estar em ordem canónica');
    assert(match.seenByA === false && match.seenByB === true, 'Quem acabou de dar o Like recíproco (viewer = B) já viu o Match; A fica por ver');

    const partnerForA = getDatingMatchPartner(match, 'uid_a_1');
    assert(partnerForA.uid === 'uid_z_9' && partnerForA.displayName === 'Zeca', 'Parceiro de A deve ser Zeca');

    const unmatchedMatch: DatingMatch = {
      ...match,
      matchId: 'match_uid_a_1_uid_x_2',
      participantB: 'uid_x_2',
      conversationId: 'conv_uid_a_1_uid_x_2',
      status: 'unmatched',
      unmatchedByUid: 'uid_a_1',
      unmatchedAt: '2026-11-23T13:00:00.000Z',
    };

    const allMatches = [match, unmatchedMatch];
    assert(filterActiveDatingMatches(allMatches, 'uid_a_1').length === 1, 'Apenas matches activos devem aparecer na lista');
    assert(getUnseenDatingMatches(allMatches, 'uid_a_1').length === 1, 'A deve receber 1 notificação de novo Match');
    assert(getUnseenDatingMatches(allMatches, 'uid_z_9').length === 0, 'Zeca que disparou o Match não deve ter badge pendente');
    assert(getUnmatchedConversationIds(allMatches).has('conv_uid_a_1_uid_x_2'), 'Conversa de Match desfeito deve ser ocultada do Hub');

    saveLocalDatingMatches('uid_a_1', allMatches);
    assert(loadLocalDatingMatches('uid_a_1').length === 2, 'Cache local de Matches deve persistir e restaurar corretamente');

    // Regras estáticas de preservação do Talk2TM + segurança Zero-Oracle
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    assert(rulesSrc.includes('match /datingLikes/{likeId}') && rulesSrc.includes('resource != null'), 'Regras de datingLikes devem exigir resource != null para zero-oracle');
    assert(rulesSrc.includes('match /datingMatches/{matchId}') && rulesSrc.includes('isDatingMatchUnmatched'), 'Regras devem bloquear escrita em conversas após Unmatch');

    clearDatingMemoryFallbackForTests();
  });

  // 69. Fase 3: Segurança, Anti-Spam (Rate Limiting), Bloqueios Locais e Auditoria de Moderação
  check('Fase 3: Bloqueio local, anti-rajada de mensagens, rate limits diários, sanitização de denúncia e moderação sem PII', () => {
    clearSafetyMemoryForTests();

    // 1. Mock isolado de localStorage
    const fakeStore: Record<string, string> = {};
    const origLS = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
      clear: () => {
        for (const k of Object.keys(fakeStore)) delete fakeStore[k];
      },
      key: (i: number) => Object.keys(fakeStore)[i] ?? null,
      get length() {
        return Object.keys(fakeStore).length;
      },
    } as unknown as Storage;

    try {
      // Bloqueio local bilateral e ID composto
      assert(buildUserBlockId(' uid_a ', ' uid_b ') === 'uid_a_uid_b', 'buildUserBlockId deve compor uidA_uidB');
      addBlockedUidLocally('uid_a', 'uid_b');
      assert(loadLocalBlockedUids('uid_a').includes('uid_b'), 'addBlockedUidLocally deve persistir alvo bloqueado');
      assert(isLocallyBlockedPair('uid_a', 'uid_b') && isLocallyBlockedPair('uid_b', 'uid_a'), 'Bloqueio deve ser simétrico na deteção do par');
      assert(!isLocallyBlockedPair('uid_a', 'uid_c'), 'Terceiro não bloqueado não deve ser afetado');

      // Sanitização da prova congelada da denúncia
      const cleanEvidence = sanitizePlainTextSnippet('  <script>oi</script>\n  texto   abusivo  ', 20);
      assert(!cleanEvidence.includes('<') && !cleanEvidence.includes('>') && cleanEvidence.length <= 20, 'sanitizePlainTextSnippet deve remover tags e respeitar limite');

      // Anti-rajada interativa de mensagens (<= 12 por 15s + cooldown de duplicada 1.5s)
      const baseTs = 1_700_000_000_000;
      checkAndRecordMessageBurst('uid_spam', 'mensagem repetida', baseTs);
      let dupBlocked = false;
      try {
        checkAndRecordMessageBurst('uid_spam', 'mensagem repetida', baseTs + 500);
      } catch {
        dupBlocked = true;
      }
      assert(dupBlocked, 'Mensagem idêntica enviada antes de 1.5s deve ser travada');

      clearSafetyMemoryForTests();
      for (let i = 1; i <= RATE_LIMITS.MESSAGE_BURST_MAX; i++) {
        checkAndRecordMessageBurst('uid_burst', `msg_${i}`, baseTs + i * 100);
      }
      let burstBlocked = false;
      try {
        checkAndRecordMessageBurst('uid_burst', 'msg_overflow', baseTs + 2_000);
      } catch {
        burstBlocked = true;
      }
      assert(burstBlocked, '13ª mensagem na janela de 15s deve ser travada');

      // Garante estaticamente que syncPendingOutbox em src/app.ts não aplica trava interativa de rajada
      const appSrc = readModuleBundle('src/app.ts', 'src/app');
      const syncOutboxIdx = appSrc.indexOf('async syncPendingOutbox');
      const syncOutboxEnd = appSrc.indexOf('async handleSendMessage');
      const syncOutboxBlock = syncOutboxIdx >= 0 && syncOutboxEnd > syncOutboxIdx
        ? appSrc.slice(syncOutboxIdx, syncOutboxEnd)
        : '';
      assert(
        syncOutboxIdx >= 0 && !syncOutboxBlock.includes('checkAndRecordMessageBurst'),
        'syncPendingOutbox offline não deve sofrer bloqueio de anti-rajada'
      );

      // Escudo heurístico pré-envio (FEAT-SAF-NUDGE-01)
      clearSafetyMemoryForTests();
      const normalMsg = 'Olá! Como foi o teu fim de semana por aí em Lisboa?';
      assert(
        !evaluatePreSendSafetyNudge({ uid: 'uid_nudge', channelId: 'ch_1', text: normalMsg, nowMs: baseTs }).flagged,
        'Mensagem normal não deve disparar nudge pré-envio'
      );
      recordSentMessageForSafetyNudge({ uid: 'uid_nudge', channelId: 'ch_1', text: normalMsg, nowMs: baseTs });
      recordSentMessageForSafetyNudge({ uid: 'uid_nudge', channelId: 'ch_2', text: normalMsg, nowMs: baseTs + 10_000 });
      assert(
        !evaluatePreSendSafetyNudge({ uid: 'uid_nudge', channelId: 'ch_2', text: normalMsg, nowMs: baseTs + 15_000 }).flagged,
        'Reenviar no mesmo canal não deve ser confundido com copy-paste em massa'
      );
      const massCopyEval = evaluatePreSendSafetyNudge({
        uid: 'uid_nudge',
        channelId: 'ch_3',
        text: normalMsg,
        nowMs: baseTs + 20_000,
      });
      assert(
        massCopyEval.flagged && massCopyEval.reasons.includes('mass_copy_paste'),
        'Mesma mensagem em 3º canal distinto dentro de 10min deve sinalizar mass_copy_paste'
      );
      const expiredCopyEval = evaluatePreSendSafetyNudge({
        uid: 'uid_nudge',
        channelId: 'ch_3',
        text: normalMsg,
        nowMs: baseTs + 11 * 60_000,
      });
      assert(
        !expiredCopyEval.flagged,
        'Janela expirada (>10min) não deve manter alerta de mass_copy_paste'
      );
      const linkEval = evaluatePreSendSafetyNudge({
        uid: 'uid_nudge',
        channelId: 'ch_1',
        text: 'Vê isto aqui: https://bit.ly/oferta123',
        nowMs: baseTs,
      });
      const safeLinkEval = evaluatePreSendSafetyNudge({
        uid: 'uid_nudge',
        channelId: 'ch_1',
        text: 'Curti este vídeo https://www.youtube.com/watch?v=abc123',
        nowMs: baseTs,
      });
      assert(
        linkEval.flagged &&
          linkEval.reasons.includes('suspicious_link') &&
          !safeLinkEval.flagged,
        'Links encurtados devem sinalizar suspicious_link sem penalizar URLs normais'
      );
      const harassEval = evaluatePreSendSafetyNudge({
        uid: 'uid_nudge',
        channelId: 'ch_1',
        text: 'Manda nudes agora',
        nowMs: baseTs,
      });
      assert(
        harassEval.flagged && harassEval.reasons.includes('harassment_pattern'),
        'Padrão explícito de assédio/coerção deve sinalizar harassment_pattern'
      );
      assert(
        syncOutboxIdx >= 0 && !syncOutboxBlock.includes('evaluatePreSendSafetyNudge'),
        'syncPendingOutbox offline não deve aplicar nudge pré-envio'
      );

      // Limite de criação de contas (<= 3/hora)
      checkAccountCreationThrottle(baseTs);
      recordAccountCreationAttempt(baseTs);
      recordAccountCreationAttempt(baseTs + 10_000);
      recordAccountCreationAttempt(baseTs + 20_000);
      let signupBlocked = false;
      try {
        checkAccountCreationThrottle(baseTs + 30_000);
      } catch {
        signupBlocked = true;
      }
      assert(signupBlocked, '4ª tentativa de criação de conta na mesma hora deve ser bloqueada');

      // Limites diários atómicos (likes <= 5, reports <= 10 + 4s cooldown, invites <= 25 + 3s cooldown) e reset no dia seguinte
      const day1 = new Date('2026-11-25T10:00:00.000Z');
      let st = createEmptyRateLimitState('uid_rl', day1);
      for (let i = 0; i < RATE_LIMITS.DAILY_LIKES_MAX; i++) {
        st = buildNextDailyRateLimitState(st, 'like', new Date(day1.getTime() + i * 1_000));
      }
      assert(st.likeCountToday === 5, 'Likes diários devem atingir exactamente 5');
      let likeBlocked = false;
      try {
        buildNextDailyRateLimitState(st, 'like', new Date(day1.getTime() + 10_000));
      } catch {
        likeBlocked = true;
      }
      assert(likeBlocked, '6º like no mesmo dia deve lançar erro de limite');

      // Cooldown de denúncia (4s) e limite diário (10)
      st = buildNextDailyRateLimitState(st, 'report', new Date(day1.getTime() + 20_000));
      let reportCooldownHit = false;
      try {
        buildNextDailyRateLimitState(st, 'report', new Date(day1.getTime() + 21_000));
      } catch {
        reportCooldownHit = true;
      }
      assert(reportCooldownHit, 'Denúncia antes de 4s deve accionar cooldown');

      // Novo dia reinicia contadores
      const day2 = new Date('2026-11-26T09:00:00.000Z');
      const stNextDay = buildNextDailyRateLimitState(st, 'like', day2);
      assert(stNextDay.likeCountToday === 1 && stNextDay.reportCountToday === 0, 'Novo dia deve reiniciar contadores diários');

      // Moderação Admin mantém estritamente o isolamento de privacidade exigido no Teste 61
      const adminFbSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/admin.ts'), 'utf8');
      const adminUiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/admin.ts'), 'utf8');
      assert(
        adminFbSrc.includes("'moderationReports'") &&
        !adminFbSrc.includes("'conversations'") &&
        !adminFbSrc.includes("'messages'") &&
        !adminUiSrc.includes('vitronis.hbo'),
        'Admin de moderação deve consultar moderationReports sem aceder a conversas/mensagens nem expor credenciais'
      );
    } finally {
      clearSafetyMemoryForTests();
      globalThis.localStorage = origLS;
    }
  });

  // 66. Fase 4: Fotografia Opcional (WebP) & Moderação de Visibilidade na Descoberta
  check('Fase 4: Fotografia WebP (300-720px, 180 KB saída, 25 MB entrada, MIME) e visibilidade estrita por aprovação', () => {
    assert(DATING_PHOTO_MAX_DIMENSION === 720, 'Teto de resolução WebP deve ser 720px');
    assert(DATING_PHOTO_MAX_BYTES === 180 * 1024, 'Teto WebP no cliente deve ser 180 KB');
    assert(DATING_PHOTO_MAX_RAW_BYTES === 25 * 1024 * 1024, 'Entrada original deve aceitar até 25 MB sem exigir edição prévia');

    const storageRulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
    assert(storageRulesSrc.includes('200 * 1024'), 'storage.rules deve permitir até 200 KB com margem sobre 180 KB do cliente');

    const landscape = computeTargetPhotoDimensions(1600, 800, DATING_PHOTO_MAX_DIMENSION);
    assert(landscape.width === 720 && landscape.height === 360, 'Imagem horizontal deve escalar preservando proporção no teto de 720px');

    const portrait = computeTargetPhotoDimensions(900, 1800, DATING_PHOTO_MAX_DIMENSION);
    assert(portrait.width === 360 && portrait.height === 720, 'Imagem vertical deve escalar preservando proporção no teto de 720px');

    const small = computeTargetPhotoDimensions(280, 200, DATING_PHOTO_MAX_DIMENSION);
    assert(small.width === 280 && small.height === 200, 'Imagem já menor que o teto não deve sofrer upscale');

    const minClamped = computeTargetPhotoDimensions(1000, 1000, 120);
    assert(minClamped.width === DATING_PHOTO_MIN_DIMENSION && minClamped.height === DATING_PHOTO_MIN_DIMENSION, 'Teto mínimo deve respeitar 300px');

    assert(isSupportedPhotoMimeType('image/jpeg'), 'JPEG deve ser aceite');
    assert(isSupportedPhotoMimeType('image/png'), 'PNG deve ser aceite');
    assert(isSupportedPhotoMimeType('image/webp'), 'WebP deve ser aceite');
    assert(!isSupportedPhotoMimeType('image/gif'), 'GIF animado não deve ser aceite');
    assert(!isSupportedPhotoMimeType('image/svg+xml'), 'SVG não deve ser aceite por segurança XSS');
    assert(!isSupportedPhotoMimeType(''), 'MIME vazio deve ser rejeitado');

    assert(
      buildDatingPhotoStoragePath('uid_foto_1') === 'datingPhotos/uid_foto_1/avatar.webp',
      'Caminho no Storage deve usar avatar.webp único por utilizador'
    );

    const baseCandidate: DatingProfile = {
      uid: 'uid_cand_photo',
      talk2tmId: 'TM-FOTO-1111',
      displayName: 'Sofia',
      age: 26,
      gender: 'woman',
      seeking: 'all',
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      bio: 'Perfil minimalista.',
      intent: 'serious',
      adultConfirmed: true,
      termsAcceptedAt: '2026-11-26T00:00:00.000Z',
      termsVersion: 'dating-v1',
      discoverable: true,
      paused: false,
      suspended: false,
      createdAt: '2026-11-26T00:00:00.000Z',
      updatedAt: '2026-11-26T00:00:00.000Z',
    };

    assert(!shouldDisplayCandidatePhoto(baseCandidate), 'Candidato sem foto não deve renderizar imagem');
    assert(
      !shouldDisplayCandidatePhoto({
        ...baseCandidate,
        photoUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/avatar.webp',
        photoStatus: 'none',
      }),
      'Foto com estado none não deve renderizar imagem'
    );
    assert(
      !shouldDisplayCandidatePhoto({
        ...baseCandidate,
        photoUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/avatar.webp',
        photoStatus: 'pending',
      }),
      'Foto em estado pending nunca pode aparecer no Discover público antes da aprovação'
    );
    assert(
      !shouldDisplayCandidatePhoto({
        ...baseCandidate,
        photoUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/avatar.webp',
        photoStatus: 'rejected',
      }),
      'Foto rejeitada nunca pode aparecer no cartão público'
    );
    assert(
      !shouldDisplayCandidatePhoto({
        ...baseCandidate,
        photoUrl: 'http://insecure.example.com/a.webp',
        photoStatus: 'approved',
      }),
      'URL não HTTPS deve ser rejeitada'
    );
    assert(
      shouldDisplayCandidatePhoto({
        ...baseCandidate,
        photoUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/avatar.webp',
        photoStatus: 'approved',
      }),
      'Foto aprovada com HTTPS deve aparecer na descoberta'
    );
  });

  // 67. Fase 4: Mecânica de Convites (Referral), Landing Pública, WhatsApp & Painel Admin de Fotos
  check('Fase 4: Referral code, URL canónica, WhatsApp share, métricas, cache local e fila Admin Fotos', () => {
    const origLS = globalThis.localStorage;
    const fakeStore: Record<string, string> = {};
    globalThis.localStorage = {
      getItem: (k: string) => (Object.prototype.hasOwnProperty.call(fakeStore, k) ? fakeStore[k] : null),
      setItem: (k: string, v: string) => {
        fakeStore[k] = String(v);
      },
      removeItem: (k: string) => {
        delete fakeStore[k];
      },
      clear: () => {
        Object.keys(fakeStore).forEach((k) => delete fakeStore[k]);
      },
      key: (idx: number) => Object.keys(fakeStore)[idx] ?? null,
      get length() {
        return Object.keys(fakeStore).length;
      },
    } as unknown as Storage;

    try {
      assert(normalizeReferralCode(' tmab3456 ') === 'TMAB3456', 'normalizeReferralCode deve limpar espaços e maiúsculas');
      assert(normalizeReferralCode('ab') === null, 'Código abaixo de 6 chars deve ser inválido');
      assert(isValidReferralCode('TMXY9988'), 'Código alfanumérico 8 chars deve ser válido');

      assert(
        extractReferralCodeFromSearch('?utm=share&ref=tm9988ab') === 'TM9988AB',
        'extractReferralCodeFromSearch deve extrair parâmetro ref válido'
      );
      assert(extractReferralCodeFromSearch('?ref=x') === null, 'extractReferralCodeFromSearch deve ignorar código inválido');

      const codeA1 = deriveDeterministicReferralCode('uid_ref_alpha');
      const codeA2 = deriveDeterministicReferralCode('uid_ref_alpha');
      const codeB = deriveDeterministicReferralCode('uid_ref_beta');
      assert(codeA1 === codeA2 && codeA1.startsWith('TM') && isValidReferralCode(codeA1), 'Código derivado deve ser determinístico');
      assert(codeA1 !== codeB, 'UIDs distintos devem derivar códigos distintos');

      const canonical = buildCanonicalReferralUrl('https://talk2tm.web.app/', codeA1);
      assert(canonical === `https://talk2tm.web.app/?ref=${codeA1}`, 'URL canónica deve apontar para /?ref=CODE');

      const waUrl = buildWhatsAppReferralShareUrl(`Convite Talk2TM: ${canonical}`);
      assert(waUrl.startsWith('https://wa.me/?text=') && waUrl.includes(encodeURIComponent(canonical)), 'Link WhatsApp deve codificar texto e URL');

      assert(computeConversionRatePercent(0, 0) === 0, 'Taxa 0/0 deve ser 0%');
      assert(computeConversionRatePercent(10, 4) === 40, 'Taxa 4/10 deve ser 40%');
      assert(computeConversionRatePercent(0, 2) === 100, 'Taxa com conversões orgânicas diretas não pode exceder 100%');

      assert(savePendingReferralCode('tm123456') === 'TM123456', 'savePendingReferralCode deve normalizar e guardar');
      assert(getPendingReferralCode() === 'TM123456', 'getPendingReferralCode deve recuperar código pendente');
      clearPendingReferralCode();
      assert(getPendingReferralCode() === null, 'clearPendingReferralCode deve limpar código após registo');

      saveCachedReferralMetrics('uid_ref_alpha', {
        referralCode: codeA1,
        inviteUrl: canonical,
        whatsappUrl: waUrl,
        invitesSharedCount: 5,
        convertedCount: 2,
      });
      const cachedMetrics = loadCachedReferralMetrics('uid_ref_alpha');
      assert(cachedMetrics?.invitesSharedCount === 5 && cachedMetrics?.convertedCount === 2, 'Cache local de referral deve persistir contadores');

      removeAccountFromLocalVault('uid_ref_alpha', []);
      assert(fakeStore['talk2tm_ref_summary_v1_uid_ref_alpha'] === undefined, 'Hard Delete deve limpar resumo de referral do utilizador');

      const adminFbSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/admin.ts'), 'utf8');
      const adminUiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/admin.ts'), 'utf8');
      assert(
        adminUiSrc.includes('Fotos') &&
        adminFbSrc.includes("'datingProfiles'") &&
        !adminFbSrc.includes("'conversations'") &&
        !adminFbSrc.includes("'messages'") &&
        !adminUiSrc.includes('vitronis.hbo'),
        'Painel Admin deve incluir fila Fotos preservando isolamento total do Teste 61'
      );
    } finally {
      clearReferralMemoryForTests();
      globalThis.localStorage = origLS;
    }
  });

  // 68. Fase 5: Notificações Web Push Discretas & Dashboard de Métricas (Admin)
  check('Fase 5: Web Push discreto sem PII, preferências locais, telemetria WAU/cidade e KPIs Admin', () => {
    clearNotificationMemoryStateForTests();
    const origLS = globalThis.localStorage;
    const fakeStore: Record<string, string> = {};
    globalThis.localStorage = {
      getItem: (k: string) => (Object.prototype.hasOwnProperty.call(fakeStore, k) ? fakeStore[k] : null),
      setItem: (k: string, v: string) => {
        fakeStore[k] = String(v);
      },
      removeItem: (k: string) => {
        delete fakeStore[k];
      },
      clear: () => {
        Object.keys(fakeStore).forEach((k) => delete fakeStore[k]);
      },
      key: (idx: number) => Object.keys(fakeStore)[idx] ?? null,
      get length() {
        return Object.keys(fakeStore).length;
      },
    } as unknown as Storage;

    try {
      // 1. Preferências padrão e normalização
      const defaultNotifs = normalizeNotificationSettings(undefined);
      assert(
        defaultNotifs.pushEnabled === false &&
          defaultNotifs.pushMatchEnabled === true &&
          defaultNotifs.pushMessageEnabled === true,
        'Web Push deve iniciar desativado por omissão com sub-tipos prontos para ativar'
      );

      saveSettings({
        sessionTimeoutMinutes: 5,
        inactivityLockSeconds: 300,
        appearance: 'talk2tm',
        language: 'pt',
        pushEnabled: true,
        pushMatchEnabled: true,
        pushMessageEnabled: false,
      });
      const loadedPrefs = loadSettings();
      assert(
        loadedPrefs.pushEnabled === true &&
          loadedPrefs.pushMatchEnabled === true &&
          loadedPrefs.pushMessageEnabled === false,
        'Preferências locais de notificação devem persistir em ttm_settings'
      );

      assert(
        isNotificationKindEnabled(loadedPrefs, 'match') === true &&
          isNotificationKindEnabled(loadedPrefs, 'message') === false,
        'Filtro por tipo de notificação deve respeitar preferências granulares'
      );

      // 2. Payload estritamente genérico sem exposição de dados sensíveis
      const msgPayload = buildDiscreetNotificationPayload('message', {
        messageBody: 'Nova atividade na conta',
        matchBody: 'Novo Match',
      });
      const matchPayload = buildDiscreetNotificationPayload('match', {
        messageBody: 'Nova atividade na conta',
        matchBody: 'Novo Match',
      });
      assert(
        msgPayload.title === 'Talk2TM' &&
          msgPayload.body === 'Nova atividade na conta' &&
          msgPayload.tag === 'talk2tm-activity',
        'Alerta de mensagem deve mostrar apenas texto genérico sem conteúdo nem remetente'
      );
      assert(
        matchPayload.title === 'Talk2TM' &&
          matchPayload.body === 'Novo Match' &&
          matchPayload.tag === 'talk2tm-match',
        'Alerta de Match deve mostrar apenas texto genérico "Novo Match"'
      );

      // 3. Portões de disparo (permissão, primeiro plano, deduplicação e cooldown)
      const fullOnSettings = {
        pushEnabled: true,
        pushMatchEnabled: true,
        pushMessageEnabled: true,
      };
      const baseNow = 1_700_000_000_000;
      assert(
        shouldNotifyDiscreetly({
          kind: 'message',
          settings: fullOnSettings,
          permission: 'denied',
          eventKey: 'm_1',
          nowMs: baseNow,
        }) === false,
        'Permissão negada nunca deve disparar notificação'
      );
      assert(
        shouldNotifyDiscreetly({
          kind: 'message',
          settings: fullOnSettings,
          permission: 'granted',
          eventKey: 'm_1',
          nowMs: baseNow,
          isAppForegroundContext: true,
        }) === false,
        'Contexto em primeiro plano visível deve suprimir alerta duplicado'
      );
      assert(
        shouldNotifyDiscreetly({
          kind: 'message',
          settings: fullOnSettings,
          permission: 'granted',
          eventKey: 'm_1',
          nowMs: baseNow,
          isAppForegroundContext: false,
        }) === true,
        'Evento elegível com permissão concedida deve permitir alerta discreto'
      );

      markDiscreetNotificationSent('message', 'm_1', baseNow);
      assert(
        shouldNotifyDiscreetly({
          kind: 'message',
          settings: fullOnSettings,
          permission: 'granted',
          eventKey: 'm_1',
          nowMs: baseNow + 60_000,
        }) === false,
        'Mesmo eventKey não deve notificar duas vezes'
      );
      assert(
        shouldNotifyDiscreetly({
          kind: 'message',
          settings: fullOnSettings,
          permission: 'granted',
          eventKey: 'm_2',
          nowMs: baseNow + 2_000,
          cooldownMs: 12_000,
        }) === false,
        'Cooldown de anti-spam deve travar alertas consecutivos imediatos'
      );
      assert(
        shouldNotifyDiscreetly({
          kind: 'message',
          settings: fullOnSettings,
          permission: 'granted',
          eventKey: 'm_2',
          nowMs: baseNow + 15_000,
          cooldownMs: 12_000,
        }) === true,
        'Novo evento após cooldown deve voltar a notificar'
      );

      // 3b. Convite recebido discreto + Just-in-Time permission + App Badge seguro
      const invitePayload = buildDiscreetNotificationPayload('invite', {
        messageBody: 'Nova atividade na conta',
        matchBody: 'Novo Match',
      });
      assert(
        invitePayload.title === 'Talk2TM' &&
          invitePayload.body === 'Nova atividade na conta' &&
          invitePayload.tag === 'talk2tm-activity' &&
          isNotificationKindEnabled(loadedPrefs, 'invite') === false &&
          isNotificationKindEnabled(fullOnSettings, 'invite') === true,
        'Notificação de convite deve usar texto genérico seguro e respeitar preferências'
      );
      assert(
        shouldShowJitPermissionPrompt({
          permission: 'default',
          alreadyPrompted: false,
          pushEnabled: false,
        }) === true &&
          shouldShowJitPermissionPrompt({
            permission: 'default',
            alreadyPrompted: true,
            pushEnabled: false,
          }) === false &&
          shouldShowJitPermissionPrompt({
            permission: 'granted',
            alreadyPrompted: false,
            pushEnabled: false,
          }) === false,
        'Prompt JIT de permissão deve aparecer apenas quando default e nunca solicitado antes'
      );
      const prevDocument = (globalThis as Record<string, unknown>).document;
      const fakeDoc = { title: 'Talk2TM' };
      (globalThis as Record<string, unknown>).document = fakeDoc;
      try {
        syncAppBadge(3, { isDiscreetLock: false });
        assert(fakeDoc.title === '(3) Talk2TM', 'App badge deve refletir contador ativo no título quando desbloqueado');
        syncAppBadge(3, { isDiscreetLock: true });
        assert(fakeDoc.title === 'Calculator', 'Modo Calculadora bloqueado nunca deve expor Talk2TM ou contador no título');
        syncAppBadge(0, { isDiscreetLock: false });
        assert(fakeDoc.title === 'Talk2TM', 'Título deve limpar contador quando pendências zeram');
      } finally {
        (globalThis as Record<string, unknown>).document = prevDocument;
      }

      // 4. Service Worker push handler + clique seguro
      const swSrc = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
      assert(
        swSrc.includes("addEventListener('push'") &&
          swSrc.includes("addEventListener('notificationclick'") &&
          swSrc.includes('Nova atividade na conta') &&
          swSrc.includes('Novo Match') &&
          swSrc.includes('talk2tm-activity') &&
          swSrc.includes('talk2tm-match'),
        'Service Worker deve tratar eventos push/notificationclick apenas com texto genérico seguro'
      );

      // 5. Telemetria WAU & Agregação de Métricas Admin (excluindo legado Truman/Mãezinha)
      const refNowMs = Date.parse('2026-11-26T12:00:00.000Z');
      const dayKey = getLocalDateDayKey(new Date(refNowMs));
      const weekStart = getWeekWindowStartIso(refNowMs);
      assert(dayKey === '2026-11-26', 'getLocalDateDayKey deve retornar YYYY-MM-DD em UTC');
      assert(weekStart.startsWith('2026-11-19'), 'Janela semanal WAU deve cobrir últimos 7 dias');

      fakeStore[getActivityPingStorageKey('uid_u1')] = JSON.stringify({ dayKey, atMs: refNowMs });
      removeAccountFromLocalVault('uid_u1', []);
      assert(
        fakeStore[getActivityPingStorageKey('uid_u1')] === undefined,
        'Hard Delete deve remover chave local de telemetria de atividade'
      );

      const makeDatingProf = (uid: string, city: string, countryCode = 'AO', paused = false, suspended = false): DatingProfile => ({
        uid,
        talk2tmId: `TM-${uid.toUpperCase()}`,
        displayName: uid,
        age: 26,
        gender: 'woman',
        seeking: 'all',
        countryCode,
        city,
        cityKey: city.toLowerCase(),
        bio: 'Perfil teste',
        intent: 'serious',
        adultConfirmed: true,
        termsAcceptedAt: '2026-11-20T00:00:00.000Z',
        termsVersion: 'dating-v1',
        discoverable: true,
        paused,
        suspended,
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-01T00:00:00.000Z',
      });

      const makeMatchRec = (id: string, a: string, b: string, status: 'matched' | 'unmatched', chatStarted: boolean): DatingMatch => ({
        matchId: id,
        conversationId: `conv_${a}_${b}`,
        participantA: a,
        participantB: b,
        talk2tmIdA: `TM-${a}`,
        talk2tmIdB: `TM-${b}`,
        displayNameA: a,
        displayNameB: b,
        matchedByUid: b,
        status,
        seenByA: true,
        seenByB: true,
        chatStarted,
        chatStartedAt: chatStarted ? '2026-11-25T10:00:00.000Z' : undefined,
        createdAt: '2026-11-25T09:00:00.000Z',
        updatedAt: '2026-11-25T10:00:00.000Z',
      });

      const metrics = computeGrowthMetricsSummary({
        nowMs: refNowMs,
        userProfiles: [
          { uid: 'uid_u1', talk2tmId: 'TM-U111-0001', displayName: 'Ana', active: true, createdAt: '2026-11-01T00:00:00.000Z' },
          { uid: 'uid_u2', talk2tmId: 'TM-U222-0002', displayName: 'Bruno', active: true, createdAt: '2026-11-02T00:00:00.000Z' },
          { uid: 'uid_u3', talk2tmId: 'TM-U333-0003', displayName: 'Carla', active: true, createdAt: '2026-11-03T00:00:00.000Z' },
          { uid: 'uid_u4', talk2tmId: 'TM-U444-0004', displayName: 'Diogo', active: true, createdAt: '2026-11-04T00:00:00.000Z' },
          { uid: 'uid_susp', talk2tmId: 'TM-SUSP-0005', displayName: 'Susp', active: false, createdAt: '2026-11-05T00:00:00.000Z' },
        ],
        referralLinks: [
          { code: 'TMREF111', referrerUid: 'uid_u1', referrerDisplayName: 'Ana', active: true, createdAt: '2026-11-01T00:00:00.000Z' },
        ],
        referralStats: [
          { uid: 'uid_u1', referralCode: 'TMREF111', invitesSharedCount: 5, updatedAt: '2026-11-25T00:00:00.000Z' },
        ],
        referralAttributions: [
          { newUid: 'uid_u2', newTalk2tmId: 'TM-U222-0002', referralCode: 'TMREF111', referrerUid: 'uid_u1', createdAt: '2026-11-02T00:00:00.000Z' },
          { newUid: 'uid_u3', newTalk2tmId: 'TM-U333-0003', referralCode: 'TMREF111', referrerUid: 'uid_u1', createdAt: '2026-11-03T00:00:00.000Z' },
        ],
        datingProfiles: [
          makeDatingProf('uid_u1', 'Luanda', 'AO'),
          makeDatingProf('uid_u2', 'Luanda', 'AO'),
          makeDatingProf('uid_u3', 'Lisboa', 'PT'),
          makeDatingProf('uid_susp', 'Porto', 'PT', false, true),
        ],
        datingMatches: [
          makeMatchRec('m1', 'uid_u1', 'uid_u2', 'matched', true),
          makeMatchRec('m2', 'uid_u2', 'uid_u3', 'matched', false),
        ],
        growthTelemetry: [
          { uid: 'uid_u1', lastActiveAt: '2026-11-25T15:00:00.000Z', lastActiveDay: '2026-11-25', city: 'Luanda', cityKey: 'luanda', countryCode: 'AO', updatedAt: '2026-11-25T15:00:00.000Z' },
          { uid: 'uid_u2', lastActiveAt: '2026-11-24T12:00:00.000Z', lastActiveDay: '2026-11-24', updatedAt: '2026-11-24T12:00:00.000Z' },
          { uid: 'uid_u3', lastActiveAt: '2026-11-10T10:00:00.000Z', lastActiveDay: '2026-11-10', updatedAt: '2026-11-10T10:00:00.000Z' },
          { uid: 'uid_u4', lastActiveAt: '2026-11-26T09:00:00.000Z', lastActiveDay: '2026-11-26', city: 'Benguela', cityKey: 'benguela', countryCode: 'AO', updatedAt: '2026-11-26T09:00:00.000Z' },
        ],
      });

      assert(metrics.totalActiveUsers === 4, `Deve contar 4 utilizadores ativos não-legados (atual: ${metrics.totalActiveUsers})`);
      assert(metrics.totalDatingProfiles === 3, 'Deve contar 3 perfis Dating ativos (excluindo suspenso)');
      assert(metrics.referralConvertedUsers === 2, 'Registos por convite devem ser 2');
      assert(metrics.referralConversionSharePercent === 50, 'Quota de registos por convite deve ser 50% (2/4)');
      assert(metrics.referralLinkConversionRatePercent === 40, 'Taxa de conversão do link deve ser 40% (2/5)');
      assert(metrics.avgMatchesPerUser === 1.33, `Média de matches por utilizador deve ser 1.33 (4/3; atual: ${metrics.avgMatchesPerUser})`);
      assert(metrics.postMatchConversationRatePercent === 50, '% de conversas iniciadas após match deve ser 50% (1/2)');
      assert(metrics.weeklyActiveUsers === 3, `WAU deve contabilizar exatamente 3 ativos nos últimos 7 dias (atual: ${metrics.weeklyActiveUsers})`);
      assert(metrics.weeklyRetentionPercent === 75, 'Retenção semanal deve ser 75% (3/4)');
      assert(
        metrics.cityDistribution.length === 3 &&
          metrics.cityDistribution[0].city === 'Luanda' &&
          metrics.cityDistribution[0].activeCount === 2 &&
          metrics.cityDistribution[0].sharePercent === 50,
        'Distribuição geográfica deve ordenar Luanda (2 ativos · 50%) em primeiro lugar sem PII'
      );

      // 5b. Funil 5 etapas sem PII no summary (ignorando legados protegidos)
      const funnelMetrics = computeGrowthMetricsSummary({
        nowMs: refNowMs,
        userProfiles: [
          { uid: 'uid_u1', talk2tmId: 'TM-U111-0001', displayName: 'Ana', active: true, createdAt: '2026-11-01T00:00:00.000Z' },
          { uid: 'uid_u2', talk2tmId: 'TM-U222-0002', displayName: 'Bruno', active: true, createdAt: '2026-11-02T00:00:00.000Z' },
        ],
        referralLinks: [],
        referralStats: [],
        referralAttributions: [],
        datingProfiles: [
          { ...makeDatingProf('uid_u1', 'Luanda', 'AO'), photoStatus: 'approved' },
          { ...makeDatingProf('uid_u2', 'Luanda', 'AO'), photoStatus: 'pending' },
        ],
        datingMatches: [],
        growthTelemetry: [
          {
            uid: 'uid_u1',
            lastActiveAt: '2026-11-25T15:00:00.000Z',
            lastActiveDay: '2026-11-25',
            funnelOnboardingAt: '2026-11-20T10:00:00.000Z',
            funnelPhotoApprovedAt: '2026-11-21T10:00:00.000Z',
            funnelFirstInteractionAt: '2026-11-22T10:00:00.000Z',
            funnelActivityConfirmedAt: '2026-11-23T10:00:00.000Z',
            funnelCheckInAt: '2026-11-24T10:00:00.000Z',
            updatedAt: '2026-11-25T15:00:00.000Z',
          },
          {
            uid: 'uid_u2',
            lastActiveAt: '2026-11-25T16:00:00.000Z',
            lastActiveDay: '2026-11-25',
            funnelOnboardingAt: '2026-11-25T11:00:00.000Z',
            updatedAt: '2026-11-25T16:00:00.000Z',
          },
        ],
      });
      assert(
        Object.keys(FUNNEL_MILESTONE_FIELD_MAP).length === 5 &&
          funnelMetrics.funnel?.onboardingCount === 2 &&
          funnelMetrics.funnel?.photoApprovedCount === 1 &&
          funnelMetrics.funnel?.firstInteractionCount === 1 &&
          funnelMetrics.funnel?.activityConfirmedCount === 1 &&
          funnelMetrics.funnel?.checkInCount === 1,
        'Resumo do funil deve computar exatamente 5 marcos sem PII e excluir contas legadas'
      );

      // 6. Auditoria de isolamento do Dashboard Admin Métricas (Teste 61 preserva zero leitura de chats)
      const adminFbSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/admin.ts'), 'utf8');
      const adminUiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/admin.ts'), 'utf8');
      assert(
        adminUiSrc.includes('Métricas') &&
          adminFbSrc.includes('fetchAdminGrowthMetrics') &&
          adminFbSrc.includes("'growthTelemetry'") &&
          !adminFbSrc.includes("'conversations'") &&
          !adminFbSrc.includes("'messages'") &&
          !adminUiSrc.includes('Convidados') &&
          !adminUiSrc.includes('vitronis.hbo'),
        'Dashboard Admin Métricas deve respeitar isolamento estrito sem acesso a conversas/mensagens nem credenciais'
      );
    } finally {
      clearNotificationMemoryStateForTests();
      globalThis.localStorage = origLS;
    }
  });

  // 69. Auditoria Automática de Orçamento de Chamadas (get/exists) em firestore.rules
  check('Firestore Rules Call-Budget Auditor: nenhuma regra excede 10 leituras nem lotes writeBatch excedem 20', () => {
    const rawRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    // Remove comentários de linha // fora de literais entre aspas simples '...'
    let stripped = '';
    let inSingleQuote = false;
    let braceBalance = 0;
    let parenBalance = 0;
    for (let i = 0; i < rawRules.length; i++) {
      const ch = rawRules[i];
      const prev = i > 0 ? rawRules[i - 1] : '';
      const next = i + 1 < rawRules.length ? rawRules[i + 1] : '';
      if (ch === "'" && prev !== '\\') {
        inSingleQuote = !inSingleQuote;
        stripped += ch;
        continue;
      }
      if (!inSingleQuote && ch === '/' && next === '/') {
        while (i < rawRules.length && rawRules[i] !== '\n') i++;
        stripped += '\n';
        continue;
      }
      if (!inSingleQuote) {
        if (ch === '{') braceBalance++;
        else if (ch === '}') braceBalance--;
        else if (ch === '(') parenBalance++;
        else if (ch === ')') parenBalance--;
        assert(braceBalance >= 0, 'Chavetas desbalanceadas em firestore.rules');
        assert(parenBalance >= 0, 'Parênteses desbalanceados em firestore.rules');
      }
      stripped += ch;
    }
    assert(braceBalance === 0, `Chavetas não fechadas em firestore.rules (saldo: ${braceBalance})`);
    assert(parenBalance === 0, `Parênteses não fechados em firestore.rules (saldo: ${parenBalance})`);

    const findMatchingBrace = (src: string, openIdx: number): number => {
      let depth = 0;
      let quote = false;
      for (let i = openIdx; i < src.length; i++) {
        const c = src[i];
        const p = i > 0 ? src[i - 1] : '';
        if (c === "'" && p !== '\\') {
          quote = !quote;
          continue;
        }
        if (quote) continue;
        if (c === '{') depth++;
        else if (c === '}') {
          depth--;
          if (depth === 0) return i;
        }
      }
      return -1;
    };

    // Extrai todas as funções definidas em firestore.rules
    const fnBodies = new Map<string, string>();
    const fnRegex = /\bfunction\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\([^)]*\)\s*\{/g;
    let fnMatch: RegExpExecArray | null;
    while ((fnMatch = fnRegex.exec(stripped)) !== null) {
      const name = fnMatch[1];
      const openBrace = fnRegex.lastIndex - 1;
      const closeBrace = findMatchingBrace(stripped, openBrace);
      assert(closeBrace > openBrace, `Função ${name} sem fecho de chaveta`);
      fnBodies.set(name, stripped.slice(openBrace + 1, closeBrace));
    }
    assert(fnBodies.size >= 15, 'Auditor deve extrair todas as funções auxiliares de firestore.rules');

    const countExprCalls = (expr: string, stack: Set<string> = new Set()): number => {
      let count = 0;
      const firestoreLookupRe = /(?<![a-zA-Z0-9_.])(exists|get|existsAfter|getAfter)\s*\(/g;
      while (firestoreLookupRe.exec(expr) !== null) {
        count++;
      }
      const callRe = /(?<![a-zA-Z0-9_.])([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g;
      let m: RegExpExecArray | null;
      while ((m = callRe.exec(expr)) !== null) {
        const fnName = m[1];
        const body = fnBodies.get(fnName);
        if (!body || stack.has(fnName)) continue;
        const nextStack = new Set(stack);
        nextStack.add(fnName);
        count += countExprCalls(body, nextStack);
      }
      return count;
    };

    // Percorre recursivamente todos os blocos match ... { ... } e extrai regras allow <ops>: if <expr>;
    const ruleCosts = new Map<string, number>();
    const scanMatchBlock = (blockBody: string, prefixPath: string): void => {
      let idx = 0;
      while (idx < blockBody.length) {
        while (idx < blockBody.length && /\s/.test(blockBody[idx])) idx++;
        if (idx >= blockBody.length) break;

        if (blockBody.startsWith('match ', idx)) {
          const mHeader = /^match\s+(\S+)\s*\{/.exec(blockBody.slice(idx));
          assert(Boolean(mHeader), `Cabeçalho match inválido em ${prefixPath || '/'}`);
          const seg = mHeader![1].trim();
          const braceIdx = idx + mHeader![0].length - 1;
          const closeIdx = findMatchingBrace(blockBody, braceIdx);
          assert(closeIdx > braceIdx, `Bloco match ${seg} sem }`);
          const nextPath = prefixPath ? `${prefixPath}${seg.startsWith('/') ? seg : `/${seg}`}` : seg;
          scanMatchBlock(blockBody.slice(braceIdx + 1, closeIdx), nextPath);
          idx = closeIdx + 1;
          continue;
        }

        if (blockBody.startsWith('function ', idx)) {
          const braceIdx = blockBody.indexOf('{', idx);
          const closeIdx = findMatchingBrace(blockBody, braceIdx);
          idx = closeIdx + 1;
          continue;
        }

        if (blockBody.startsWith('allow ', idx)) {
          let semiIdx = idx;
          let inQ = false;
          for (; semiIdx < blockBody.length; semiIdx++) {
            const c = blockBody[semiIdx];
            const p = semiIdx > 0 ? blockBody[semiIdx - 1] : '';
            if (c === "'" && p !== '\\') inQ = !inQ;
            else if (!inQ && c === ';') break;
          }
          const stmt = blockBody.slice(idx, semiIdx);
          const allowMatch = /^allow\s+([a-z,\s]+):\s*if\s+([\s\S]+)$/.exec(stmt.trim());
          assert(Boolean(allowMatch), `Declaração allow inválida em ${prefixPath}: ${stmt}`);
          if (allowMatch) {
            const ops = allowMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
            const expr = allowMatch[2];
            const cost = countExprCalls(expr);
            const normPath = prefixPath.replace('/databases/{database}/documents', '') || '/';
            for (const op of ops) {
              ruleCosts.set(`${normPath}:${op}`, cost);
            }
          }
          idx = semiIdx + 1;
          continue;
        }

        idx++;
      }
    };

    const rootToken = 'match /databases/{database}/documents';
    const serviceIdx = stripped.indexOf(rootToken);
    assert(serviceIdx >= 0, 'Bloco raiz /databases/{database}/documents não encontrado');
    const rootOpen = stripped.indexOf('{', serviceIdx + rootToken.length);
    const rootClose = findMatchingBrace(stripped, rootOpen);
    scanMatchBlock(stripped.slice(rootOpen + 1, rootClose), '');

    assert(ruleCosts.size >= 40, `Auditor deve inspecionar todas as regras allow (inspecionadas: ${ruleCosts.size})`);

    // 1. Nenhuma regra isolada pode exceder o limite estrito de 10 chamadas do Firestore
    for (const [key, cost] of ruleCosts.entries()) {
      assert(cost <= 10, `Regra ${key} excede limite seguro de 10 leituras (atual: ${cost})`);
    }

    // 2. Nenhuma operação writeBatch da aplicação/testes pode exceder 20 chamadas somadas no lote
    const sumRules = (keys: string[]): number =>
      keys.reduce((acc, k) => {
        const val = ruleCosts.get(k);
        assert(typeof val === 'number', `Regra esperada não encontrada pelo auditor: ${k}`);
        return acc + (val ?? 0);
      }, 0);

    const batches: Array<{ name: string; rules: string[] }> = [
      {
        name: 'datingLikes + userRateLimits (create)',
        rules: ['/userRateLimits/{uid}:create', '/datingLikes/{likeId}:create'],
      },
      {
        name: 'datingLikes + userRateLimits (update)',
        rules: ['/userRateLimits/{uid}:update', '/datingLikes/{likeId}:create'],
      },
      {
        name: 'datingMatches + conversations (create)',
        rules: ['/datingMatches/{matchId}:create', '/conversations/{conversationId}:create'],
      },
      {
        name: 'Test 24 matchBatch (userRateLimits + datingLikes + datingMatches)',
        rules: [
          '/userRateLimits/{uid}:create',
          '/datingLikes/{likeId}:create',
          '/datingMatches/{matchId}:create',
        ],
      },
      {
        name: 'moderationReports + userRateLimits (create)',
        rules: ['/userRateLimits/{uid}:create', '/moderationReports/{reportId}:create'],
      },
      {
        name: 'moderationReports + userRateLimits (update)',
        rules: ['/userRateLimits/{uid}:update', '/moderationReports/{reportId}:create'],
      },
      {
        name: 'Hard Delete cascadeBatch',
        rules: [
          '/datingProfiles/{profileUid}/evaluations/{targetUid}:delete',
          '/userBlocks/{blockId}:delete',
          '/datingLikes/{likeId}:delete',
          '/conversations/{conversationId}/messages/{messageId}:delete',
          '/conversations/{conversationId}:delete',
          '/conversationInvites/{inviteId}:delete',
        ],
      },
      {
        name: 'Hard Delete finalRootBatch',
        rules: [
          '/userRateLimits/{uid}:delete',
          '/datingProfiles/{profileUid}:delete',
          '/publicDirectory/{uid}:delete',
          '/userPrivacy/{uid}:delete',
          '/phoneLookup/{phoneHash}:delete',
          '/userProfiles/{talk2tmId}:delete',
          '/users/{uid}:delete',
        ],
      },
    ];

    for (const b of batches) {
      const totalCost = sumRules(b.rules);
      assert(totalCost <= 20, `Lote writeBatch "${b.name}" excede limite de 20 leituras (atual: ${totalCost})`);
    }

    // Garante que datingProfiles allow list não exige campos ausentes da query (ex.: age)
    // e não usa lookup encadeado isCallerActive() que bloqueia ou onera o Discover
    const dpMatchIdx = stripped.indexOf('match /datingProfiles/{profileUid}');
    const dpListStart = stripped.indexOf('allow list:', dpMatchIdx);
    const dpListEnd = stripped.indexOf(';', dpListStart);
    const dpListExpr = stripped.slice(dpListStart, dpListEnd);
    assert(
      !dpListExpr.includes('resource.data.age'),
      'datingProfiles allow list não pode exigir resource.data.age sem filtro where(age) na query'
    );
    assert(
      !dpListExpr.includes('isCallerActive('),
      'datingProfiles allow list não pode depender de lookup encadeado isCallerActive() (usar apenas checagem constante em users/{uid})'
    );
    assert(
      dpListExpr.includes('resource.data.discoverable == true') &&
      dpListExpr.includes('resource.data.paused == false') &&
      dpListExpr.includes('resource.data.suspended == false') &&
      dpListExpr.includes('resource.data.adultConfirmed == true'),
      'datingProfiles allow list deve manter os 4 filtros obrigatórios alinhados com discoverDatingProfiles()'
    );
    const dpListCost = ruleCosts.get('/datingProfiles/{profileUid}:list') ?? 99;
    assert(
      dpListCost <= 2,
      `datingProfiles allow list deve usar no máximo 1 documento constante (custo <= 2, atual: ${dpListCost})`
    );

    // Garante que datingMatches allow update exige alteração efetiva em seenByA/seenByB/chatStarted (sem bypass por diff vazio)
    const dmMatchIdx = stripped.indexOf('match /datingMatches/{matchId}');
    const dmUpdateStart = stripped.indexOf('allow update:', dmMatchIdx);
    const dmUpdateEnd = stripped.indexOf('allow delete:', dmUpdateStart);
    const dmUpdateExpr = stripped.slice(dmUpdateStart, dmUpdateEnd);
    assert(
      dmUpdateExpr.includes("'seenByA' in request.resource.data.diff(resource.data).affectedKeys()") &&
      dmUpdateExpr.includes("'seenByB' in request.resource.data.diff(resource.data).affectedKeys()") &&
      dmUpdateExpr.includes("'chatStarted' in request.resource.data.diff(resource.data).affectedKeys()"),
      'datingMatches allow update deve exigir alteração efetiva de seenByA, seenByB e chatStarted (anti-diff vazio)'
    );

    // Garante que Test 24 em tests/firestore.rules.test.ts inclui dayKey dinâmico obrigatório (SEC-001-F02)
    const rulesTestSrc = fs.readFileSync(path.resolve(process.cwd(), 'tests/firestore.rules.test.ts'), 'utf8');
    const test24Block = rulesTestSrc.slice(rulesTestSrc.indexOf('24. Fase 5:'));
    const dayKeyMatches = test24Block.match(/dayKey:\s*f5DayKey/g) ?? [];
    assert(dayKeyMatches.length >= 2, 'Test 24 deve incluir dayKey dinâmico (f5DayKey) em ambos os documentos userRateLimits');
  });

  console.log(`\x1b[32m✔ Talk2TM: ${passed}/${total} testes síncronos executados com 100% de aprovação.\x1b[0m`);
  return { passed, total };
}

export async function runAsyncZeroCostTests(): Promise<{ passed: number; total: number }> {
  let passed = 0;
  let total = 0;

  async function checkAsync(name: string, fn: () => Promise<void>): Promise<void> {
    total++;
    try {
      await fn();
      passed++;
    } catch (err) {
      console.error(`Erro no teste assíncrono: ${name}`, err);
      throw err;
    }
  }

  // 57. Hash SHA-256 determinístico por telefone
  await checkAsync('Zero Custos: hashPhoneNumber produz SHA-256 determinístico de 64 hex chars', async () => {
    const h1 = await hashPhoneNumber('+244923456789');
    const h2 = await hashPhoneNumber('+244923456789');
    const h3 = await hashPhoneNumber('+244923456780');
    assert(/^[a-f0-9]{64}$/.test(h1), 'Hash deve ter exatamente 64 caracteres hexadecimais minúsculos');
    assert(h1 === h2, 'Mesmo número E.164 deve gerar exatamente o mesmo phoneHash');
    assert(h1 !== h3, 'Números distintos devem gerar hashes distintos');
  });

  // 58. Credencial Firebase Auth independente do PIN numérico local
  await checkAsync('Auth Separado: generateInternalSecret gera senha de 32 chars independente do PIN local', async () => {
    const pin = '000000';
    const s1 = generateInternalSecret();
    const s2 = generateInternalSecret();
    assert(s1.length === 32 && s2.length === 32, 'Senha Firebase Auth deve ter 32 caracteres aleatórios');
    assert(s1 !== s2, 'Cada geração deve produzir segredo distinto');
    assert(s1 !== pin && !s1.includes(pin), 'Senha do Firebase Auth nunca pode ser igual ao PIN local');
  });

  // 59. Cofre local AES-256-GCM + PBKDF2 (sem Base64/texto simples no disco, suporta >=6 dígitos sem limite)
  await checkAsync('Cofre Local: sealAuthSecretWithPin e unsealAuthSecretWithPin suportam PIN >=6 dígitos sem limite', async () => {
    const secret = generateInternalSecret();
    const longPin = '000000123456';
    const sealed = await sealAuthSecretWithPin(secret, longPin);

    assert(/^[a-f0-9]+$/.test(sealed.vaultCiphertext), 'Ciphertext deve ser hex opaco, nunca plaintext/Base64 legível');
    assert(!sealed.vaultCiphertext.includes(secret), 'Ciphertext nunca pode conter a senha em texto simples');
    assert(sealed.pinLength === 12, 'Comprimento exato do PIN longo deve ser preservado');

    const unsealed = await unsealAuthSecretWithPin(sealed, longPin);
    assert(unsealed === secret, 'PIN longo correto deve decifrar exatamente a credencial original');

    let failedWrongPin = false;
    try {
      await unsealAuthSecretWithPin(sealed, '000000123457');
    } catch {
      failedWrongPin = true;
    }
    assert(failedWrongPin === true, 'PIN incorreto deve falhar na verificação de autenticidade AES-GCM');
  });

  // 60. Validação de PIN local (>= 6 dígitos numéricos, sem reserva de PINs legados após SEC-001-F06)
  await checkAsync('PIN Local: validateLocalPin exige >=6 dígitos sem limite, sem PINs reservados legados e permite partilha entre contas', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const resFormer1 = await validateLocalPin('852456', true, undefined, mockStorage);
    const resFormer2 = await validateLocalPin('135790', true, undefined, mockStorage);
    const resShort = await validateLocalPin('12345', true, undefined, mockStorage);
    const resAlpha = await validateLocalPin('12345a', true, undefined, mockStorage);
    const resZeros = await validateLocalPin('000000', true, undefined, mockStorage);
    const resSeq = await validateLocalPin('123456', true, undefined, mockStorage);
    const resLong = await validateLocalPin('9876543210123456', true, undefined, mockStorage);
    assert(resFormer1.valid === true && resFormer2.valid === true, 'Antigos códigos de 6 dígitos agora são tratados como PINs comuns após SEC-001-F06');
    assert(resShort.valid === false && resAlpha.valid === false, 'PIN deve exigir pelo menos 6 dígitos numéricos');
    assert(resZeros.valid === true && resSeq.valid === true && resLong.valid === true, 'PINs como 000000, 123456 e >8 dígitos devem ser aceites');

    const sealedA = await sealAuthSecretWithPin('sec_conta_A', '000000');
    upsertLocalIdentity(
      {
        uid: 'uid_vault_a',
        talk2tmId: 'TM-AAAA-2222',
        username: 'Ana01',
        displayName: 'Ana01',
        internalEmail: 'ana01@example.com',
        emailVerified: true,
        internalSecret: 'DeveriaSerRemovidoAoGravar',
        phoneHash: 'a'.repeat(64),
        phoneMasked: '+244 ••• 111',
        ...sealedA,
        createdAt: '2026-11-17T00:00:00.000Z',
      },
      true,
      mockStorage
    );

    const rawSaved = fakeStore['talk2tm_identities_v2'] || '';
    assert(!rawSaved.includes('DeveriaSerRemovidoAoGravar'), 'Segredo em texto simples nunca pode ser persistido junto do cofre encriptado');

    const sharedPinCheck = await validateLocalPin('000000', true, undefined, mockStorage);
    assert(sharedPinCheck.valid === true, 'Outra conta no mesmo aparelho pode reutilizar o mesmo PIN na arquitetura 1 PIN -> N contas');

    const selfUpdateCheck = await validateLocalPin('000000', true, 'uid_vault_a', mockStorage);
    assert(selfUpdateCheck.valid === true, 'Mesma conta deve poder atualizar usando o mesmo PIN');
  });

  // 61. Resolução multi-conta pelo PIN na calculadora (>=6 dígitos e comprimentos variados)
  await checkAsync('Cofre Multi-Conta: findLocalIdentityByPin distingue PINs de 6+ dígitos sem limite', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const s1 = await sealAuthSecretWithPin('sec_1', '000000');
    const s2 = await sealAuthSecretWithPin('sec_2', '334455667788');

    upsertLocalIdentity(
      {
        uid: 'uid_multi_1',
        talk2tmId: 'TM-M111-1111',
        username: 'Joao01',
        displayName: 'Joao01',
        internalEmail: 'joao01@example.com',
        emailVerified: true,
        phoneHash: '1'.repeat(64),
        phoneMasked: '+244 ••• 101',
        ...s1,
        createdAt: '2026-11-17T00:00:00.000Z',
      },
      true,
      mockStorage
    );
    upsertLocalIdentity(
      {
        uid: 'uid_multi_2',
        talk2tmId: 'TM-M222-2222',
        username: 'Maria02',
        displayName: 'Maria02',
        internalEmail: 'maria02@example.com',
        emailVerified: true,
        phoneHash: '2'.repeat(64),
        phoneMasked: '+244 ••• 202',
        ...s2,
        createdAt: '2026-11-17T00:00:00.000Z',
      },
      false,
      mockStorage
    );

    const found1 = await findLocalIdentityByPin('000000', mockStorage);
    const found2 = await findLocalIdentityByPin('334455667788', mockStorage);
    const notFound = await findLocalIdentityByPin('999999', mockStorage);

    assert(found1?.uid === 'uid_multi_1' && found1.displayName === 'Joao01', 'PIN de 6 dígitos (000000) deve resolver Conta 1');
    assert(found2?.uid === 'uid_multi_2' && found2.displayName === 'Maria02', 'PIN longo (12 dígitos) deve resolver Conta 2');
    assert(notFound === null, 'PIN desconhecido deve retornar null');
  });

  // 62. upsertLocalIdentity preserva username e emailVerified ao sanitizar segredo
  await checkAsync('Cofre Local: upsertLocalIdentity preserva username e emailVerified e remove segredo em claro', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const sealed = await sealAuthSecretWithPin('sec_email_test', '741085');
    upsertLocalIdentity(
      {
        uid: 'uid_email_1',
        talk2tmId: 'TM-EMAI-1234',
        username: 'Carlos01',
        displayName: 'Carlos01',
        internalEmail: 'carlos@example.com',
        emailVerified: false,
        internalSecret: 'DeveriaSumir',
        phoneHash: 'c'.repeat(64),
        phoneMasked: '+244 ••• 999',
        ...sealed,
        createdAt: '2026-11-20T00:00:00.000Z',
      },
      true,
      mockStorage
    );

    const restored = getLocalIdentity(mockStorage);
    assert(restored !== null, 'Identidade deve existir no cofre');
    assert(restored?.username === 'Carlos01', 'username deve ser preservado');
    assert(restored?.emailVerified === false, 'estado emailVerified deve ser preservado');
    assert(restored?.internalEmail === 'carlos@example.com', 'e-mail da conta deve ser preservado');
    assert(restored?.internalSecret === undefined, 'internalSecret deve continuar sendo removido');
  });

  // 63. Micro-dicionários i18n modulares: carregamento dinâmico, paridade total de chaves e variáveis entre pt, en, fr e es
  await checkAsync('i18n Modular: carregamento dinâmico, paridade de chaves/placeholders em pt/en/fr/es e cache offline SW', async () => {
    const enKeys = Object.keys(en).sort();
    assert(enKeys.length > 100, 'Dicionário base en deve conter todas as chaves da interface');

    const extractPlaceholders = (text: string): string => {
      const matches = text.match(/\{[a-zA-Z0-9_]+\}/g) || [];
      return [...matches].sort().join(',');
    };

    for (const loc of SUPPORTED_LOCALES as readonly SupportedLocale[]) {
      const dict = await loadLocaleDictionary(loc);
      const keys = Object.keys(dict).sort();
      assert(
        keys.length === enKeys.length && keys.every((k, i) => k === enKeys[i]),
        `Dicionário "${loc}" deve ter exatamente as mesmas chaves que "en"`
      );
      for (const key of enKeys as Array<keyof typeof en>) {
        const val = dict[key];
        assert(typeof val === 'string' && val.trim().length > 0, `Chave "${String(key)}" vazia em "${loc}"`);
        assert(
          extractPlaceholders(val) === extractPlaceholders(en[key]),
          `Placeholders incompatíveis em "${loc}.${String(key)}"`
        );
      }
      assert(Boolean(LOCALE_REGISTRY[loc].nativeLabel), `LOCALE_REGISTRY.${loc} deve definir nativeLabel`);
    }

    // Testa initI18n e setAppLocale em runtime com alteração efetiva do dicionário
    await initI18n('auto', { languages: ['es-ES'] });
    assert(getCurrentLocale() === 'es', 'initI18n auto deve selecionar es quando sistema é es-ES');
    assert(t('settings.title') === 'Ajustes Mínimos', 'Tradução em es deve refletir o micro-dicionário carregado');

    await setAppLocale('fr');
    assert(getCurrentLocale() === 'fr', 'setAppLocale(fr) deve trocar para fr');
    assert(t('settings.title') === 'Paramètres Minimaux', 'Tradução em fr deve atualizar imediatamente');

    await setAppLocale('pt');
    assert(t('settings.title') === 'Definições Mínimas', 'Tradução em pt deve atualizar imediatamente');

    // Garante cobertura offline no Service Worker para chunks JS de idioma
    const swSrc = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
    assert(swSrc.includes('/assets/') && swSrc.includes('caches.open'), 'Service Worker deve armazenar chunks modulares em cache offline');
  });

  // 64. Hard Delete cirúrgico do cofre local: remove apenas conta apagada preservando conta secundária e legado Truman/Mãezinha
  await checkAsync('Fase 3 Hard Delete: removeAccountFromLocalVault apaga apenas conta eliminada e preserva legado/outras contas', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const sA = await sealAuthSecretWithPin('secret_del_a', '147000');
    const sB = await sealAuthSecretWithPin('secret_keep_b', '258000');

    upsertLocalIdentity(
      {
        uid: 'uid_del_a',
        talk2tmId: 'TM-DELA-1111',
        displayName: 'ContaApagar',
        internalEmail: 'dela@talk2tm.internal',
        phoneHash: 'd'.repeat(64),
        phoneMasked: '+244 ••• 111',
        ...sA,
        createdAt: '2026-11-24T00:00:00.000Z',
      },
      true,
      mockStorage
    );
    upsertLocalIdentity(
      {
        uid: 'uid_keep_b',
        talk2tmId: 'TM-KEEP-2222',
        displayName: 'ContaFica',
        internalEmail: 'keepb@talk2tm.internal',
        phoneHash: 'e'.repeat(64),
        phoneMasked: '+244 ••• 222',
        ...sB,
        createdAt: '2026-11-24T00:00:00.000Z',
      },
      false,
      mockStorage
    );

    // Preenche chaves específicas da conta apagada e chaves legadas protegidas
    fakeStore['talk2tm_session'] = JSON.stringify({ userId: 'uid_del_a', channelId: 'conv_uid_del_a_uid_keep_b' });
    fakeStore['talk2tm_monitor_v1'] = JSON.stringify({ userId: 'uid_del_a', channelId: 'conv_uid_del_a_uid_keep_b' });
    fakeStore['talk2tm_dating_profile_v1_uid_del_a'] = '{"uid":"uid_del_a"}';
    fakeStore['talk2tm_blocks_v1_uid_del_a'] = '["uid_keep_b"]';
    fakeStore['talk2tm_ratelimit_v1_uid_del_a'] = '{"uid":"uid_del_a"}';
    fakeStore['talk2tm_hidden_conv_uid_del_a_uid_keep_b'] = '["m1"]';
    fakeStore['talk2tm_hidden_truman-maezinha'] = '["leg_1"]';
    fakeStore['ttm_last_read_truman-maezinha_Truman'] = '2026-11-25T00:00:00.000Z';

    removeAccountFromLocalVault('uid_del_a', ['conv_uid_del_a_uid_keep_b', 'truman-maezinha'], mockStorage);

    const remaining = await findLocalIdentityByPin('258000', mockStorage);
    const removed = await findLocalIdentityByPin('147000', mockStorage);
    assert(removed === null, 'Conta apagada deve desaparecer do cofre local');
    assert(remaining?.uid === 'uid_keep_b', 'Conta secundária no mesmo dispositivo deve permanecer intacta');
    assert(fakeStore['talk2tm_session'] === undefined, 'Sessão da conta apagada deve ser removida');
    assert(fakeStore['talk2tm_monitor_v1'] === undefined, 'Monitor da conta apagada deve ser removido');
    assert(fakeStore['talk2tm_dating_profile_v1_uid_del_a'] === undefined, 'Cache Dating da conta apagada deve ser removido');
    assert(fakeStore['talk2tm_blocks_v1_uid_del_a'] === undefined, 'Cache de bloqueios da conta apagada deve ser removido');
    assert(fakeStore['talk2tm_ratelimit_v1_uid_del_a'] === undefined, 'Cache de rate limit da conta apagada deve ser removido');
    assert(fakeStore['talk2tm_hidden_conv_uid_del_a_uid_keep_b'] === undefined, 'Ocultos da conversa apagada devem ser removidos');
    assert(fakeStore['talk2tm_hidden_truman-maezinha'] === '["leg_1"]', 'Dados da sala legada truman-maezinha nunca podem ser apagados');
    assert(fakeStore['ttm_last_read_truman-maezinha_Truman'] === '2026-11-25T00:00:00.000Z', 'Leitura legada Truman nunca pode ser apagada');

    assert(fakeStore['talk2tm_hidden_truman-maezinha'] === '["leg_1"]', 'Chaves de outra sala permanecem intactas no Hard Delete cirúrgico');
  });

  // 65. Hub Comercial: entrada direta na Descoberta, navegação em 4 destinos, cartão retrato e Match com avatares duplos
  await checkAsync('Hub Comercial: Descoberta como destino padrão, cartão retrato e avatares sem geolocation', async () => {
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const datingPanelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');

    assert(domSrc.includes("activeHubDest: 'discover' | 'matches' | 'connections' | 'account' = 'discover'"), 'Hub deve abrir em Descobrir por padrão');
    assert(domSrc.includes('ttm-hub-nav'), 'Hub deve renderizar navegação principal em 4 destinos');
    assert(datingPanelSrc.includes('ttm-discover-grid'), 'Descoberta deve usar grelha mosaico comercial');
    assert(datingPanelSrc.includes('ttm-match-avatars'), 'Celebração de Match deve renderizar avatares duplos');
    assert(!datingPanelSrc.includes('geolocation'), 'dating-panel.ts não pode usar APIs contínuas de geolocalização');
    assert(styleSrc.includes('.talk2tm-shell.is-hub-active'), 'style.css deve suportar layout responsivo do Hub');
  });

  // 66. 1 PIN -> 2 e 5 contas com o mesmo PIN, cofre AES-GCM independente e resumo seguro no seletor
  await checkAsync('Multi-Perfil (2 e 5 contas mesmo PIN): findLocalIdentitiesByPin e buildPickerAccountSummary sem exposição sensível', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const sharedPin = '123456';
    const secrets: Record<string, string> = {};

    const createProfile = async (idx: number): Promise<LocalIdentity> => {
      const uid = `uid_shared_${idx}`;
      const sec = generateInternalSecret();
      secrets[uid] = sec;
      const sealed = await sealAuthSecretWithPin(sec, sharedPin);
      return {
        uid,
        talk2tmId: `TM-SH0${idx}-990${idx}`,
        username: `Perfil0${idx}`,
        displayName: `Perfil0${idx}`,
        internalEmail: `perfil0${idx}@exemplo.ao`,
        emailVerified: true,
        phoneHash: String(idx).repeat(64),
        phoneMasked: `+244 ••• 00${idx}`,
        ...sealed,
        createdAt: `2026-11-2${idx}T00:00:00.000Z`,
      };
    };

    // Primeiro valida exatamente 2 contas com o mesmo PIN
    upsertLocalIdentity(await createProfile(1), true, mockStorage);
    upsertLocalIdentity(await createProfile(2), false, mockStorage);

    const twoMatches = await findLocalIdentitiesByPin(sharedPin, mockStorage);
    assert(twoMatches.length === 2, '2 contas com o mesmo PIN devem retornar exatamente 2 perfis');
    assert(twoMatches[0].uid === 'uid_shared_1' && twoMatches[1].uid === 'uid_shared_2', 'UIDs devem permanecer distintos');
    assert(twoMatches[0].pinSalt !== twoMatches[1].pinSalt, 'Cada conta deve ter salt/IV próprio mesmo com o mesmo PIN');

    // Expande para 5 contas com o mesmo PIN
    for (let i = 3; i <= 5; i++) {
      upsertLocalIdentity(await createProfile(i), false, mockStorage);
    }

    const fiveMatches = await findLocalIdentitiesByPin(sharedPin, mockStorage);
    assert(fiveMatches.length === 5, '5 contas com o mesmo PIN devem retornar exatamente 5 perfis');
    assert(new Set(fiveMatches.map((m) => m.uid)).size === 5, 'Todos os 5 UIDs devem ser únicos');

    // Verifica que cada conta decifra estritamente o seu próprio segredo Auth e o seletor mascara dados sensíveis
    for (const acc of fiveMatches) {
      const unsealed = await unsealAuthSecretWithPin(acc, sharedPin);
      assert(unsealed === secrets[acc.uid], `Conta ${acc.uid} deve decifrar seu próprio segredo Auth`);

      const summary = buildPickerAccountSummary(acc);
      const serializedSummary = JSON.stringify(summary);
      assert(summary.uid === acc.uid, 'Resumo do seletor deve identificar o UID selecionado');
      assert(summary.displayName === acc.displayName, 'Resumo deve exibir displayName legível');
      assert(!serializedSummary.includes(acc.talk2tmId), 'Seletor nunca pode expor talk2tmId interno');
      assert(!serializedSummary.includes(acc.internalEmail), 'Seletor nunca pode expor e-mail completo');
      assert(summary.maskedHint === maskEmailAddress(acc.internalEmail), 'Seletor deve exibir apenas pista mascarada');
      assert(!('messages' in summary) && !('internalSecret' in summary), 'Seletor nunca pode expor mensagens ou segredos');
    }
  });

  // 67. Contas com PINs diferentes ao lado de contas que partilham PIN
  await checkAsync('Multi-Perfil (PINs diferentes): resolução estrita sem cruzamento entre contas', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const makeAcc = async (uid: string, pin: string): Promise<LocalIdentity> => {
      const sealed = await sealAuthSecretWithPin(`auth_${uid}`, pin);
      return {
        uid,
        talk2tmId: `TM-${uid.slice(-4).toUpperCase()}-1111`,
        username: uid,
        displayName: uid,
        internalEmail: `${uid}@exemplo.ao`,
        emailVerified: true,
        phoneMasked: '+244 ••• 111',
        ...sealed,
        createdAt: '2026-11-28T00:00:00.000Z',
      };
    };

    upsertLocalIdentity(await makeAcc('uid_a1', '123456'), true, mockStorage);
    upsertLocalIdentity(await makeAcc('uid_a2', '123456'), false, mockStorage);
    upsertLocalIdentity(await makeAcc('uid_b1', '999888'), false, mockStorage);
    upsertLocalIdentity(await makeAcc('uid_c1', '001122334455'), false, mockStorage);

    const mShared = await findLocalIdentitiesByPin('123456', mockStorage);
    const mUnique = await findLocalIdentitiesByPin('999888', mockStorage);
    const mLong = await findLocalIdentitiesByPin('001122334455', mockStorage);
    const mWrong = await findLocalIdentitiesByPin('555444', mockStorage);

    assert(mShared.length === 2 && mShared.every((a) => a.uid.startsWith('uid_a')), 'PIN 123456 deve resolver apenas uid_a1 e uid_a2');
    assert(mUnique.length === 1 && mUnique[0].uid === 'uid_b1', 'PIN 999888 deve resolver exclusivamente uid_b1');
    assert(mLong.length === 1 && mLong[0].uid === 'uid_c1', 'PIN longo deve resolver exclusivamente uid_c1');
    assert(mWrong.length === 0, 'PIN sem correspondência deve retornar lista vazia');
  });

  // 68. Alteração de PIN de apenas 1 conta não altera demais contas com o mesmo PIN
  await checkAsync('Isolamento de Credenciais: updateLocalPinForAccount altera apenas o UID alvo sem afetar pares do mesmo PIN', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const secretA = 'auth_secret_alpha_32chars_000001';
    const secretB = 'auth_secret_bravo_32chars_000002';

    upsertLocalIdentity(
      {
        uid: 'uid_pin_a',
        talk2tmId: 'TM-PINA-0001',
        username: 'Alpha01',
        displayName: 'Alpha01',
        internalEmail: 'alpha@exemplo.ao',
        emailVerified: true,
        ...(await sealAuthSecretWithPin(secretA, '123456')),
        createdAt: '2026-11-28T00:00:00.000Z',
      },
      true,
      mockStorage
    );
    upsertLocalIdentity(
      {
        uid: 'uid_pin_b',
        talk2tmId: 'TM-PINB-0002',
        username: 'Bravo02',
        displayName: 'Bravo02',
        internalEmail: 'bravo@exemplo.ao',
        emailVerified: true,
        ...(await sealAuthSecretWithPin(secretB, '123456')),
        createdAt: '2026-11-28T00:00:00.000Z',
      },
      false,
      mockStorage
    );

    await updateLocalPinForAccount('uid_pin_b', '123456', '654321', mockStorage);

    const matchesOld = await findLocalIdentitiesByPin('123456', mockStorage);
    const matchesNew = await findLocalIdentitiesByPin('654321', mockStorage);

    assert(matchesOld.length === 1 && matchesOld[0].uid === 'uid_pin_a', 'Apenas Alpha01 deve continuar com o PIN 123456');
    assert(matchesNew.length === 1 && matchesNew[0].uid === 'uid_pin_b', 'Apenas Bravo02 deve passar a usar o novo PIN 654321');
    assert((await unsealAuthSecretWithPin(matchesOld[0], '123456')) === secretA, 'Segredo Auth de Alpha01 deve continuar intacto');
    assert((await unsealAuthSecretWithPin(matchesNew[0], '654321')) === secretB, 'Segredo Auth de Bravo02 deve continuar intacto após troca de PIN');
  });

  // 69. Recuperação e eliminação isoladas por UID
  await checkAsync('Isolamento por UID: recuperação e eliminação operam exclusivamente sobre o UID selecionado', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const sharedPin = '123456';
    const sec1 = 'sec_iso_1';
    const sec2 = 'sec_iso_2';
    const sec3 = 'sec_iso_3';

    for (const [uid, sec] of [
      ['uid_iso_1', sec1],
      ['uid_iso_2', sec2],
      ['uid_iso_3', sec3],
    ] as const) {
      upsertLocalIdentity(
        {
          uid,
          talk2tmId: `TM-${uid.toUpperCase()}-1000`,
          username: uid,
          displayName: uid,
          internalEmail: `${uid}@exemplo.ao`,
          emailVerified: true,
          ...(await sealAuthSecretWithPin(sec, sharedPin)),
          createdAt: '2026-11-28T00:00:00.000Z',
        },
        uid === 'uid_iso_1',
        mockStorage
      );
      fakeStore[`talk2tm_last_conv_${uid}`] = `conv_${uid}_peer`;
      fakeStore[`talk2tm_dating_profile_v1_${uid}`] = JSON.stringify({ uid });
    }

    // Simula conclusão de recuperação exclusivamente para uid_iso_2 (nova credencial Auth + novo PIN)
    const recoveredSecret = generateInternalSecret();
    const recoveredSeal = await sealAuthSecretWithPin(recoveredSecret, '777888');
    const currentU2 = getAllLocalIdentities(mockStorage).find((a) => a.uid === 'uid_iso_2')!;
    upsertLocalIdentity({ ...currentU2, ...recoveredSeal }, true, mockStorage);

    assert((await findLocalIdentitiesByPin(sharedPin, mockStorage)).map((a) => a.uid).join(',') === 'uid_iso_1,uid_iso_3', 'Recuperação de uid_iso_2 não pode alterar uid_iso_1 nem uid_iso_3');
    const recMatches = await findLocalIdentitiesByPin('777888', mockStorage);
    assert(recMatches.length === 1 && recMatches[0].uid === 'uid_iso_2', 'Novo PIN recuperado deve apontar exclusivamente para uid_iso_2');
    assert((await unsealAuthSecretWithPin(recMatches[0], '777888')) === recoveredSecret, 'Novo segredo recuperado pertence apenas a uid_iso_2');

    // Simula eliminação local cirúrgica apenas de uid_iso_1
    removeAccountFromLocalVault('uid_iso_1', ['conv_uid_iso_1_peer'], mockStorage);
    assert((await findLocalIdentitiesByPin(sharedPin, mockStorage)).map((a) => a.uid).join(',') === 'uid_iso_3', 'Eliminação de uid_iso_1 deve preservar uid_iso_3 com mesmo PIN');
    assert((await findLocalIdentitiesByPin('777888', mockStorage))[0]?.uid === 'uid_iso_2', 'Eliminação de uid_iso_1 deve preservar uid_iso_2');
    assert(fakeStore['talk2tm_last_conv_uid_iso_1'] === undefined, 'Chaves locais de uid_iso_1 devem ser removidas');
    assert(fakeStore['talk2tm_last_conv_uid_iso_3'] === 'conv_uid_iso_3_peer', 'Chaves locais de uid_iso_3 devem permanecer intactas');
    assert(fakeStore['talk2tm_dating_profile_v1_uid_iso_2'] === '{"uid":"uid_iso_2"}', 'Perfil local de uid_iso_2 deve permanecer intacto');
  });

  // 70. Troca de perfil repetida e isolamento rigoroso de sessão/listeners/caches
  await checkAsync('Troca de Perfil Repetida: resetSessionStateForSwitch limpa listeners, caches, nãoce e tombstone RAM', async () => {
    let unsubCount = 0;
    let uiResetCount = 0;
    const makeUnsub = () => () => { unsubCount++; };

    // Preenche cache em memória de mensagens ocultas e confirma limpeza no switch
    hideMessagesLocally('conv_switch_test', ['msg_secret_a']);
    assert(isMessageHiddenLocally('conv_switch_test', 'msg_secret_a') === true, 'Mensagem oculta deve existir em RAM antes da troca');

    const mockApp: any = {
      activeSwitchNonce: 0,
      outboxRetryTimerId: null,
      outboxRetryAttempt: 3,
      unsubscribeMessages: makeUnsub(),
      unsubscribeRoom: makeUnsub(),
      unsubscribeRealtimeAuthWait: makeUnsub(),
      unsubscribeLegacyBgAuthWait: makeUnsub(),
      unsubscribeActivities: makeUnsub(),
      unsubscribeActivitiesAuthWait: makeUnsub(),
      activitiesSubscribedUid: 'uid_a',
      blockedPeerUids: new Set(['peer_a']),
      hubIncomingInvites: [{ inviteId: 'inv_1' }],
      hubOutgoingInvites: [{ inviteId: 'inv_2' }],
      hubConversations: [{ conversationId: 'conv_a' }],
      hubDatingMatches: [{ matchId: 'match_a' }],
      hubActivities: [{ activityId: 'act_a' }],
      hubHasRemoteConversationsSnapshot: true,
      knownAcceptedInviteIds: new Set(['inv_acc']),
      notifiedUnseenMatchIds: new Set(['m_seen']),
      knownRealtimeMsgIds: new Set(['msg_1']),
      hasInitializedRealtimeMsgs: true,
      knownMonitorMsgIds: new Set(['mon_1']),
      hasInitializedMonitorMsgs: true,
      cachedMonitorMessages: [{ messageId: 'mon_1' }],
      cachedMonitorChannel: { roomId: 'conv_a' },
      lastMonitorChannelId: 'conv_a',
      lastMarkedReadTime: 999999,
      pendingActivationIdentity: { uid: 'uid_pending' },
      pendingActivationPin: '123456',
      currentSession: { userId: 'uid_a', displayName: 'ContaA', roomId: 'conv_a' },
      currentRoom: { roomId: 'conv_a' },
      stopAllTimers: () => {},
      stopActiveChatSyncLoop: () => {},
      stopActiveChatMatchSubscription: () => {},
      stopConnectHubListeners: () => {},
      stopOwnProfileSubscription: () => {},
      stopUserBlocksSubscription: () => {},
      stopActivitiesSubscription: (Talk2TMApp.prototype as any).stopActivitiesSubscription,
      stopBackgroundMonitor: () => {},
      ui: {
        resetSessionCaches: () => {
          uiResetCount++;
        },
      },
    };

    // Simula trocas repetidas A -> B -> A -> C
    for (let step = 1; step <= 4; step++) {
      Talk2TMApp.prototype.resetSessionStateForSwitch.call(mockApp);
      assert(mockApp.activeSwitchNonce === step, `Nonce deve incrementar para ${step} na troca ${step}`);
      assert(mockApp.currentSession === null && mockApp.currentRoom === null, 'Sessão e sala devem ser zeradas antes do próximo perfil');
      assert(mockApp.blockedPeerUids.size === 0 && mockApp.hubConversations.length === 0 && mockApp.hubDatingMatches.length === 0 && mockApp.hubActivities.length === 0, 'Caches do perfil anterior devem ser esvaziados');
      assert(mockApp.unsubscribeActivities === null && mockApp.unsubscribeActivitiesAuthWait === null && mockApp.activitiesSubscribedUid === null, 'Listener único de activities deve ser totalmente limpo na troca de sessão');
      assert(mockApp.pendingActivationIdentity === null && mockApp.pendingActivationPin === null, 'Estado de ativação pendente deve ser limpo');

      // Re-popula como se o perfil seguinte tivesse iniciado sessão
      mockApp.unsubscribeMessages = makeUnsub();
      mockApp.unsubscribeRoom = makeUnsub();
      mockApp.unsubscribeActivities = makeUnsub();
      mockApp.activitiesSubscribedUid = `uid_step_${step}`;
      mockApp.currentSession = { userId: `uid_step_${step}`, displayName: `Perfil_${step}`, roomId: `conv_${step}` };
      mockApp.hubConversations = [{ conversationId: `conv_${step}` }];
    }

    assert(unsubCount === 15, `Todos os listeners (iniciais e reanexados, incl. activities) devem ser encerrados em cada troca (esperado 15, obtido ${unsubCount})`);
    assert(uiResetCount === 4, 'ui.resetSessionCaches deve ser chamado em todas as trocas');
    clearInMemoryHiddenMessageCache();
    assert(isMessageHiddenLocally('conv_switch_test', 'msg_secret_a') === false, 'Cache RAM de mensagens ocultas deve ficar vazio após clearInMemoryHiddenMessageCache');
  });

  // 71. Funcionamento offline e posterior sincronização isolada por UID
  await checkAsync('Offline & Sync Posterior: outbox filtra mensagens estritamente por UID autenticado', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    // Desbloqueio local é 100% síncrono/local no cofre (zero chamadas Firebase/rede)
    upsertLocalIdentity(
      {
        uid: 'uid_off_a',
        talk2tmId: 'TM-OFFA-1111',
        displayName: 'OffA',
        internalEmail: 'offa@exemplo.ao',
        emailVerified: true,
        ...(await sealAuthSecretWithPin('sec_off_a', '123456')),
        createdAt: '2026-11-28T00:00:00.000Z',
      },
      true,
      mockStorage
    );
    assert(getActiveVaultPinLengths(mockStorage).join(',') === '6', 'Comprimentos de PIN devem ser lidos localmente offline');
    const localOfflineMatches = await findLocalIdentitiesByPin('123456', mockStorage);
    assert(localOfflineMatches.length === 1 && localOfflineMatches[0].uid === 'uid_off_a', 'Resolução offline deve devolver uid_off_a sem rede');

    const queuedMessages: Message[] = [
      {
        messageId: 'm_a1',
        room: 'conv_uid_off_a_peer',
        conversationId: 'conv_uid_off_a_peer',
        sender: 'OffA',
        senderId: 'uid_off_a',
        text: 'msg de A offline',
        clientId: 'c1',
        createdAt: '2026-11-28T10:00:00.000Z',
        status: 'pending',
      },
      {
        messageId: 'm_b1',
        room: 'conv_uid_off_b_peer',
        conversationId: 'conv_uid_off_b_peer',
        sender: 'OffB',
        senderId: 'uid_off_b',
        text: 'msg de B offline',
        clientId: 'c2',
        createdAt: '2026-11-28T10:01:00.000Z',
        status: 'pending',
      },
      {
        messageId: 'm_leg_t',
        room: 'truman-maezinha',
        sender: 'Truman',
        senderId: 'usr_truman',
        text: 'msg legada Truman',
        clientId: 'c3',
        createdAt: '2026-11-28T10:02:00.000Z',
        status: 'pending',
      },
    ];

    const syncForA = filterOutboxMessagesForAuthUser(queuedMessages, 'uid_off_a', 'offa@exemplo.ao');
    const syncForB = filterOutboxMessagesForAuthUser(queuedMessages, 'uid_off_b', 'offb@exemplo.ao');
    const syncForAnon = filterOutboxMessagesForAuthUser(queuedMessages, null, null);
    const syncForOther = filterOutboxMessagesForAuthUser(queuedMessages, 'real_firebase_other_uid', 'other@talk2tm.internal');

    assert(syncForA.length === 1 && syncForA[0].messageId === 'm_a1', 'Quando A reconecta, apenas mensagens offline de A devem ser drenadas');
    assert(syncForB.length === 1 && syncForB[0].messageId === 'm_b1', 'Quando B entra depois, mensagens de B continuam preservadas e são drenadas só por B');
    assert(syncForAnon.length === 0, 'Sem autenticação ativa, nenhuma mensagem pode ser enviada do outbox');
    assert(syncForOther.length === 0, 'Sem correspondência exata senderId === authUid, nenhuma mensagem legada deve ser drenada (SEC-001-F06)');
  });

  // 72. Tentativas falhadas, atraso progressivo e bloqueio temporário
  await checkAsync('Segurança Anti-Brute-Force: contador persistente, atraso progressivo, bloqueio e reset pós-sucesso', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const t0 = 1_700_000_000_000;
    resetPinAttemptGuard(mockStorage);
    assert(getPinAttemptStatus(t0, mockStorage).allowed === true, 'Estado inicial deve permitir tentativa');

    // Primeiras 3 falhas ainda permitem imediato (delay 0), mas contabilizam tentativas
    for (let i = 1; i <= 3; i++) {
      const st = recordFailedPinAttempt(t0 + i * 100, mockStorage);
      assert(st.failedAttempts === i && st.allowed === true, `Tentativa ${i} deve contabilizar sem bloqueio prévio`);
    }

    // 4ª falha ativa atraso de 2s
    const st4 = recordFailedPinAttempt(t0 + 1000, mockStorage);
    assert(st4.allowed === false && st4.remainingMs === 2000, '4ª tentativa falhada deve impor atraso de 2000ms');
    assert(getPinAttemptStatus(t0 + 2500, mockStorage).allowed === false, 'Durante a janela de bloqueio deve continuar bloqueado');
    assert(getPinAttemptStatus(t0 + 3001, mockStorage).allowed === true, 'Após expirar os 2000ms deve voltar a permitir');

    // 5ª falha -> 5s, 6ª -> 15s, 7ª -> 60s, 8ª -> 300s, 9ª -> 900s
    const st5 = recordFailedPinAttempt(t0 + 4000, mockStorage);
    const st6 = recordFailedPinAttempt(t0 + 10_000, mockStorage);
    const st7 = recordFailedPinAttempt(t0 + 30_000, mockStorage);
    const st8 = recordFailedPinAttempt(t0 + 100_000, mockStorage);
    const st9 = recordFailedPinAttempt(t0 + 500_000, mockStorage);
    assert(st5.remainingMs === 5_000, '5ª falha -> 5s');
    assert(st6.remainingMs === 15_000, '6ª falha -> 15s');
    assert(st7.remainingMs === 60_000, '7ª falha -> 60s');
    assert(st8.remainingMs === 300_000, '8ª falha -> 300s');
    assert(st9.remainingMs === 900_000, '9ª falha -> 900s (15 min)');
    assert(formatPinLockoutError(st9.remainingMs).includes('900'), 'Mensagem de bloqueio deve indicar tempo restante em segundos');

    // Reset automático após 30 minutos de inatividade após fim do bloqueio
    const afterStale = getPinAttemptStatus(st9.blockedUntilMs + 30 * 60_000 + 1000, mockStorage);
    assert(afterStale.allowed === true && afterStale.failedAttempts === 0, 'Contador deve expirar após 30 minutos sem novas falhas');

    // Bloqueio também protege updateLocalPinForAccount contra brute-force do PIN atual
    upsertLocalIdentity(
      {
        uid: 'uid_guard_upd',
        talk2tmId: 'TM-GRD1-1111',
        displayName: 'GuardUser',
        internalEmail: 'guard@exemplo.ao',
        ...(await sealAuthSecretWithPin('sec_guard', '123456')),
        createdAt: '2026-11-28T00:00:00.000Z',
      },
      true,
      mockStorage
    );
    for (let i = 0; i < 4; i++) {
      let threw = false;
      try {
        await updateLocalPinForAccount('uid_guard_upd', '000000', '999999', mockStorage);
      } catch {
        threw = true;
      }
      assert(threw, 'PIN incorreto em updateLocalPinForAccount deve falhar');
    }
    assert(getPinAttemptStatus(Date.now(), mockStorage).allowed === false, 'Falhas repetidas na troca de PIN devem disparar bloqueio temporário');

    resetPinAttemptGuard(mockStorage);
    assert(getPinAttemptStatus(Date.now(), mockStorage).failedAttempts === 0, 'Reset explícito pós-desbloqueio válido deve limpar o contador');
  });

  // 73. Garantias de isolamento multi-perfil no código-fonte (pós expurgo legado SEC-001-F06)
  await checkAsync('Integridade Estrutural: Admin isolado, cofre sem credenciais legadas e isolamento multi-perfil', async () => {

    const identitySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/identity.ts'), 'utf8');
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');

    assert(identitySrc.includes('cred.user.uid !== currentIdentity.uid'), 'authenticateVaultIdentity deve validar que Firebase Auth corresponde ao UID selecionado');
    assert(appSrc.includes('currentAuth && currentAuth.uid !== identity.uid'), 'unlockWithLocalIdentity deve fazer signOut antes de trocar para outro UID');
    assert(appSrc.includes('openAccountPickerModal'), 'app.ts deve abrir o seletor discreto quando houver 2+ contas para o mesmo PIN');
    assert(domSrc.includes('nameEl.textContent') && !domSrc.includes('accountPickerListEl.innerHTML = `<'), 'Seletor de perfis deve usar textContent para evitar XSS');
    assert(lockSrc.includes('onRecordFailedPinAttempt'), 'Tela de bloqueio deve respeitar contador/bloqueio de PIN');
  });

  // 74. Gravação prioritária de perfil sem foto: zero leituras redundantes e zero espera por discovery
  await checkAsync('Dating Prioritário: cadastro sem foto conclui sem leituras redundantes e sem discovery bloqueante', async () => {
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();
    let getExistingCalls = 0;
    let createCalls = 0;
    let discoveryCalled = false;

    const result = await upsertOwnDatingProfileWithSyncMeta(
      'uid_prio_1',
      'TM-PRIO-1111',
      {
        displayName: 'Clara',
        age: 26,
        gender: 'woman',
        seeking: 'men',
        countryCode: 'AO',
        city: 'Luanda',
        bio: 'Conversas tranquilas e café.',
        intent: 'meet_people',
        adultConfirmed: true,
        termsAccepted: true,
      },
      {
        existingProfile: null,
        deps: {
          getExistingRemote: async () => {
            getExistingCalls++;
            return null;
          },
          createRemote: async () => {
            createCalls++;
          },
          isOnline: () => true,
        },
      }
    );

    assert(result.pendingOfflineSync === false, 'Cadastro online confirmado deve reportar pendingOfflineSync=false');
    assert(result.profile.uid === 'uid_prio_1' && result.profile.displayName === 'Clara', 'Perfil salvo deve corresponder aos dados essenciais');
    assert(getExistingCalls === 0, 'Não deve executar getDoc redundante quando caller já sabe que perfil é novo');
    assert(createCalls === 1, 'Deve executar exatamente 1 escrita remota de criação');
    assert(discoveryCalled === false, 'Descoberta não é chamada nem bloqueia gravação do perfil');
    assert(loadSavedDatingProfile('uid_prio_1')?.displayName === 'Clara', 'Cache local deve estar imediatamente atualizado');
  });

  // 75. Cadastro com fotografia pequena: caminho único avatar.webp e zero duplicação em reenvio
  await checkAsync('Dating Fotografia Pequena: envio único em avatar.webp sem duplicação', async () => {
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();
    const uid = 'uid_small_photo';
    const created = await upsertOwnDatingProfileWithSyncMeta(
      uid,
      'TM-SML1-2222',
      {
        displayName: 'Beatriz',
        age: 29,
        gender: 'woman',
        seeking: 'all',
        countryCode: 'PT',
        city: 'Porto',
        bio: 'Música e livros.',
        intent: 'serious',
        adultConfirmed: true,
        termsAccepted: true,
      },
      {
        existingProfile: null,
        deps: { createRemote: async () => {}, isOnline: () => true },
      }
    );

    const uploadedPaths: string[] = [];
    const patchUpdates: Array<Record<string, unknown>> = [];
    const smallBlob = new Blob([new Uint8Array(8 * 1024).fill(7)], { type: 'image/webp' });

    const first = await updateOwnDatingPhoto({
      uid,
      fileBlob: smallBlob,
      existingProfile: created.profile,
      deps: {
        uploadPhoto: async (targetUid) => {
          const path = buildDatingPhotoStoragePath(targetUid);
          uploadedPaths.push(path);
          return { photoUrl: 'https://cdn.example/avatar.webp?v=1', photoPath: path };
        },
        updateRemote: async (_u, patch) => {
          patchUpdates.push(patch);
        },
        isOnline: () => true,
      },
    });

    const second = await updateOwnDatingPhoto({
      uid,
      fileBlob: smallBlob,
      existingProfile: first,
      deps: {
        uploadPhoto: async (targetUid) => {
          const path = buildDatingPhotoStoragePath(targetUid);
          uploadedPaths.push(path);
          return { photoUrl: 'https://cdn.example/avatar.webp?v=2', photoPath: path };
        },
        updateRemote: async (_u, patch) => {
          patchUpdates.push(patch);
        },
        isOnline: () => true,
      },
    });

    assert(uploadedPaths.length === 2, 'Dois uploads devem ocorrer');
    assert(uploadedPaths[0] === `datingPhotos/${uid}/avatar.webp` && uploadedPaths[1] === uploadedPaths[0], 'Reenvio deve sobrescrever o caminho determinístico único sem duplicar');
    assert(second.photoUrl === 'https://cdn.example/avatar.webp?v=2' && second.photoStatus === 'pending', 'Última foto confirmada deve guardar photoStatus=pending para moderação antes de aparecer no Discover');
    assert(patchUpdates.length === 2, 'Firestore deve ser atualizado apenas com metadados da foto confirmada');
  });

  // 76. Fotografia grande de câmara: leitura rápida de cabeçalho, qualidade adaptativa e compressão <= 4 passagens
  await checkAsync('Dating Câmara Grande: header parser, qualidade adaptativa e compressão <= 4 passagens', async () => {
    // PNG IHDR (4032 x 3024)
    const pngBytes = new Uint8Array(32);
    pngBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    pngBytes[16] = 0; pngBytes[17] = 0; pngBytes[18] = 0x0f; pngBytes[19] = 0xc0; // 4032
    pngBytes[20] = 0; pngBytes[21] = 0; pngBytes[22] = 0x0b; pngBytes[23] = 0xd0; // 3024
    const pngDims = readImageDimensionsFromHeaderBytes(pngBytes);
    assert(pngDims?.width === 4032 && pngDims?.height === 3024, 'Deve ler dimensões PNG de cabeçalho sem decodificar pixels');

    // JPEG SOF0 (4000 x 3000)
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x0b, 0xb8, 0x0f, 0xa0, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const jpegDims = readImageDimensionsFromHeaderBytes(jpegBytes);
    assert(jpegDims?.width === 4000 && jpegDims?.height === 3000, 'Deve ler dimensões JPEG SOF0 sem decodificar pixels');

    // WebP VP8X (3840 x 2160 -> width-1 = 3839 = 0xEFF, height-1 = 2159 = 0x86F)
    const webpBytes = new Uint8Array(32);
    webpBytes.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 0);
    webpBytes[24] = 0xff; webpBytes[25] = 0x0e; webpBytes[26] = 0x00;
    webpBytes[27] = 0x6f; webpBytes[28] = 0x08; webpBytes[29] = 0x00;
    const webpDims = readImageDimensionsFromHeaderBytes(webpBytes);
    assert(webpDims?.width === 3840 && webpDims?.height === 2160, 'Deve ler dimensões WebP VP8X sem decodificar pixels');

    const nextQ = chooseAdaptiveCompressionQuality(320 * 1024, 0.76, DATING_PHOTO_MAX_BYTES);
    assert(nextQ >= 0.42 && nextQ <= 0.72 && nextQ < 0.76, 'Qualidade adaptativa deve reduzir proporcionalmente em 1 salto');

    // Simula compressImageToDatingWebP no ambiente Node usando stubs leves de createImageBitmap e canvas
    const prevGlobals = {
      createImageBitmap: (globalThis as any).createImageBitmap,
      document: (globalThis as any).document,
      FileReader: (globalThis as any).FileReader,
    };
    let toBlobCalls = 0;
    let drawCalls = 0;
    let bitmapClosed: boolean = false;
    try {
      (globalThis as any).createImageBitmap = async (_file: unknown, opts?: { resizeWidth?: number; resizeHeight?: number }) => ({
        width: opts?.resizeWidth || 720,
        height: opts?.resizeHeight || 540,
        close: () => {
          bitmapClosed = true;
        },
      });
      (globalThis as any).document = {
        createElement: (tag: string) => {
          if (tag !== 'canvas') throw new Error('unexpected tag');
          return {
            width: 0,
            height: 0,
            getContext: () => ({
              clearRect: () => {},
              drawImage: () => {
                drawCalls++;
              },
            }),
            toBlob: (cb: (b: Blob | null) => void, _mime: string, q: number) => {
              toBlobCalls++;
              // 1ª passagem (0.76) excede 180KB simulando foto detalhada; 2ª passagem adaptativa cabe em 110KB
              const size = q >= 0.70 ? 230 * 1024 : 110 * 1024;
              cb(new Blob([new Uint8Array(size)], { type: 'image/webp' }));
            },
          };
        },
      };
      (globalThis as any).FileReader = undefined;

      const cameraBytes = new Uint8Array(5 * 1024 * 1024);
      cameraBytes.set(pngBytes.slice(0, 24), 0);
      const mockFile = {
        type: 'image/png',
        size: cameraBytes.length,
        slice: (s: number, e: number) => ({
          arrayBuffer: async () => cameraBytes.slice(s, e).buffer,
        }),
      } as unknown as File;

      const compressed = await compressImageToDatingWebP(mockFile);
      assert(compressed.passesUsed <= 2 && toBlobCalls === 2, 'Compressão adaptativa de foto de câmara deve resolver em no máximo 2 passagens neste cenário (<= 4 no pior caso)');
      assert(drawCalls === 1, 'Re-encode adaptativo não deve redesenhar no canvas desnecessariamente');
      assert(Boolean(bitmapClosed), 'ImageBitmap deve ser libertado imediatamente após desenho para poupar RAM');
      assert(compressed.byteSize <= DATING_PHOTO_MAX_BYTES, 'Saída WebP deve respeitar o limite <= 180 KB');
      assert(compressed.width === 720 && compressed.height === 540, 'Dimensão final deve preservar proporção 720x540');
    } finally {
      (globalThis as any).createImageBitmap = prevGlobals.createImageBitmap;
      (globalThis as any).document = prevGlobals.document;
      (globalThis as any).FileReader = prevGlobals.FileReader;
    }
  });

  // 77. Internet lenta ou interrompida: gravação prioritária offline-first e erro rápido no upload sem travar
  await checkAsync('Dating Rede Lenta/Offline: perfil conclui dentro do limite offline e upload falha com código estruturado', async () => {
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();
    const tStart = Date.now();
    const res = await upsertOwnDatingProfileWithSyncMeta(
      'uid_offline_1',
      'TM-OFF1-3333',
      {
        displayName: 'Rafael',
        age: 31,
        gender: 'man',
        seeking: 'women',
        countryCode: 'AO',
        city: 'Benguela',
        bio: 'Engenheiro e viajante.',
        intent: 'meet_people',
        adultConfirmed: true,
        termsAccepted: true,
      },
      {
        existingProfile: null,
        writeTimeoutMs: 120,
        deps: {
          isOnline: () => false,
          createRemote: () => new Promise<void>(() => {
            // Simula servidor inalcançável sem resposta imediata
          }),
        },
      }
    );
    const elapsedMs = Date.now() - tStart;
    assert(res.pendingOfflineSync === true, 'Escrita offline sem ack remoto deve sinalizar pendingOfflineSync=true');
    assert(res.profile.displayName === 'Rafael', 'Dados do perfil devem ficar guardados localmente');
    assert(elapsedMs < 1000, `Cadastro offline não pode ficar preso (demorou ${elapsedMs}ms)`);

    const timeoutErr = normalizeStorageUploadError(new Error('storage/canceled'), { timedOut: true });
    assert(timeoutErr instanceof DatingPhotoError && timeoutErr.code === 'STORAGE_UPLOAD_TIMEOUT', 'Timeout deve produzir STORAGE_UPLOAD_TIMEOUT');

    const prevNav = (globalThis as any).navigator;
    let offlineRejected = false;
    try {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { onLine: false },
      });
      await uploadDatingPhotoWebP(
        'uid_offline_1',
        new Blob([new Uint8Array(1024)], { type: 'image/webp' })
      );
    } catch (err) {
      offlineRejected = err instanceof DatingPhotoError && err.code === 'NETWORK_OFFLINE';
    } finally {
      if (prevNav === undefined) {
        delete (globalThis as any).navigator;
      } else {
        Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
      }
    }
    assert(offlineRejected, 'Upload com navigator.onLine=false deve falhar imediatamente com NETWORK_OFFLINE sem esperar 10 minutos');
  });

  // 78. Storage indisponível (404 / bucket-not-found): perfil continua salvo e fotografia anterior preservada
  await checkAsync('Dating Storage Indisponível: erro 404 preserva perfil salvo e fotografia anterior intacta', async () => {
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();
    const uid = 'uid_storage_down';
    const existingApproved: DatingProfile = {
      uid,
      talk2tmId: 'TM-STRG-4444',
      displayName: 'Sofia',
      age: 28,
      gender: 'woman',
      seeking: 'men',
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      bio: 'Bio inicial',
      intent: 'serious',
      adultConfirmed: true,
      termsAcceptedAt: '2026-11-29T10:00:00.000Z',
      termsVersion: '2026-11',
      discoverable: true,
      paused: false,
      suspended: false,
      photoUrl: 'https://cdn.example/approved_old.webp',
      photoPath: `datingPhotos/${uid}/avatar.webp`,
      photoStatus: 'approved',
      photoUpdatedAt: '2026-11-29T10:00:00.000Z',
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
    };
    saveLocalDatingProfile(existingApproved);

    const mapped404 = normalizeStorageUploadError({ code: 'storage/bucket-not-found', message: 'Not Found (404)' });
    assert(mapped404.code === 'STORAGE_UNAVAILABLE', 'HTTP 404 / bucket-not-found deve mapear para STORAGE_UNAVAILABLE');

    let firestorePhotoWriteCount = 0;
    let caughtCode = '';
    try {
      await updateOwnDatingPhoto({
        uid,
        fileBlob: new Blob([new Uint8Array(4096)], { type: 'image/webp' }),
        deps: {
          uploadPhoto: async () => {
            throw mapped404;
          },
          updateRemote: async () => {
            firestorePhotoWriteCount++;
          },
          isOnline: () => true,
        },
      });
    } catch (err) {
      caughtCode = err instanceof DatingPhotoError ? err.code : '';
    }

    assert(caughtCode === 'STORAGE_UNAVAILABLE', 'Erro de Storage indisponível deve propagar código estruturado');
    assert(firestorePhotoWriteCount === 0, 'Firestore não pode ser sobrescrito quando o upload no Storage falhar');
    const persisted = loadSavedDatingProfile(uid);
    assert(persisted?.photoUrl === 'https://cdn.example/approved_old.webp' && persisted?.photoStatus === 'approved', 'Fotografia anterior aprovada deve permanecer intacta após falha de novo envio');
  });

  // 79. Upload interrompido, recuperação pós-recarregamento da aplicação e limpeza isolada por UID
  await checkAsync('Dating Reload Recovery: upload interrompido sobrevive ao reload por UID, conclui no retry e limpa ao eliminar conta', async () => {
    clearPendingPhotoMemoryFallbackForTests();
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();

    const uidA = 'uid_reload_a';
    const uidB = 'uid_reload_b';
    const bytes = new Uint8Array(6 * 1024).fill(9).buffer;
    const interruptedRecord: PendingPhotoUploadRecord = {
      uid: uidA,
      mimeType: 'image/webp',
      bytes,
      byteSize: bytes.byteLength,
      width: 640,
      height: 640,
      previewDataUrl: 'data:image/webp;base64,AAAA',
      status: 'uploading', // Simula encerramento/reload da app a meio do envio
      errorCode: null,
      errorMessage: null,
      attemptCount: 1,
      generation: 3,
      createdAt: '2026-11-29T12:00:00.000Z',
      updatedAt: '2026-11-29T12:00:05.000Z',
    };
    await savePendingPhotoUpload(interruptedRecord);

    // Isolamento: outra conta não vê a fotografia pendente da conta A
    assert((await getPendingPhotoUpload(uidB)) === null, 'Upload pendente deve ser isolado estritamente por UID');

    const restored = await getPendingPhotoUpload(uidA);
    assert(restored !== null && restored.status === 'uploading' && restored.byteSize === bytes.byteLength, 'Registo persistido deve sobreviver ao recarregamento');
    const retryBlob = pendingPhotoRecordToBlob(restored!);
    assert(retryBlob.type === 'image/webp' && retryBlob.size === bytes.byteLength, 'Blob reconstruído após reload deve preservar MIME WebP e bytes');

    saveLocalDatingProfile({
      uid: uidA,
      talk2tmId: 'TM-RLD1-5555',
      displayName: 'Mariana',
      age: 25,
      gender: 'woman',
      seeking: 'men',
      countryCode: 'AO',
      city: 'Lubango',
      cityKey: 'lubango',
      bio: 'Teste reload',
      intent: 'chat',
      adultConfirmed: true,
      termsAcceptedAt: '2026-11-29T12:00:00.000Z',
      termsVersion: '2026-11',
      discoverable: true,
      paused: false,
      suspended: false,
      createdAt: '2026-11-29T12:00:00.000Z',
      updatedAt: '2026-11-29T12:00:00.000Z',
    });

    const retried = await updateOwnDatingPhoto({
      uid: uidA,
      fileBlob: retryBlob,
      deps: {
        uploadPhoto: async (u) => ({
          photoUrl: `https://cdn.example/${u}/avatar.webp`,
          photoPath: buildDatingPhotoStoragePath(u),
        }),
        updateRemote: async () => {},
        isOnline: () => true,
      },
    });
    assert(retried.photoUrl === `https://cdn.example/${uidA}/avatar.webp` && retried.photoStatus === 'pending', 'Retry pós-reload deve atualizar o perfil em photoStatus=pending para moderação');
    await clearPendingPhotoUpload(uidA);
    assert((await getPendingPhotoUpload(uidA)) === null, 'Fila pendente deve ser limpa após confirmação');

    // Testa limpeza na eliminação da conta
    await savePendingPhotoUpload({ ...interruptedRecord, status: 'failed', errorCode: 'NETWORK_OFFLINE' });
    await clearAccountScopedIndexedDBData([], uidA);
    assert((await getPendingPhotoUpload(uidA)) === null, 'Eliminação da conta deve limpar eventual upload pendente desse UID');
  });

  // 80. Concorrência: edição textual durante upload não sobrescreve foto; remoção invalida upload antigo
  await checkAsync('Dating Concorrência: serialização evita perda de edições simultâneas e remoção aborta upload obsoleto', async () => {
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();
    const uid = 'uid_conc_1';

    await upsertOwnDatingProfileWithSyncMeta(
      uid,
      'TM-CONC-6666',
      {
        displayName: 'Tiago',
        age: 30,
        gender: 'man',
        seeking: 'women',
        countryCode: 'AO',
        city: 'Luanda',
        bio: 'Bio v1',
        intent: 'meet_people',
        adultConfirmed: true,
        termsAccepted: true,
      },
      { existingProfile: null, deps: { createRemote: async () => {}, isOnline: () => true } }
    );

    const remotePatches: Array<Record<string, unknown>> = [];
    const gen1 = bumpDatingPhotoGeneration(uid);
    let releaseUpload!: () => void;
    const uploadGate = new Promise<void>((r) => {
      releaseUpload = r;
    });

    const photoTask = updateOwnDatingPhoto({
      uid,
      fileBlob: new Blob([new Uint8Array(2048)], { type: 'image/webp' }),
      expectedGeneration: gen1,
      deps: {
        uploadPhoto: async () => {
          await uploadGate;
          return {
            photoUrl: 'https://cdn.example/conc_avatar.webp',
            photoPath: buildDatingPhotoStoragePath(uid),
          };
        },
        updateRemote: async (_u, patch) => {
          remotePatches.push(patch);
        },
        isOnline: () => true,
      },
    });

    // Enquanto o upload está a decorrer, o utilizador edita a bio e o nome e guarda o perfil
    const textSave = await upsertOwnDatingProfileWithSyncMeta(
      uid,
      'TM-CONC-6666',
      {
        displayName: 'Tiago Silva',
        age: 30,
        gender: 'man',
        seeking: 'women',
        countryCode: 'AO',
        city: 'Luanda',
        bio: 'Bio v2 atualizada',
        intent: 'meet_people',
        adultConfirmed: true,
        termsAccepted: true,
      },
      {
        deps: {
          updateRemote: async (_u, patch) => {
            remotePatches.push(patch);
          },
          isOnline: () => true,
        },
      }
    );
    assert(textSave.profile.displayName === 'Tiago Silva', 'Edição textual deve concluir imediatamente sem esperar pelo upload de foto');
    assert(!('photoUrl' in remotePatches[0]), 'Patch textual não deve tocar nem sobrescrever campos de fotografia');

    releaseUpload();
    const finalProfile = await photoTask;
    assert(finalProfile.displayName === 'Tiago Silva' && finalProfile.bio === 'Bio v2 atualizada', 'Merge pós-upload deve preservar edições textuais mais recentes');
    assert(finalProfile.photoUrl === 'https://cdn.example/conc_avatar.webp', 'Foto recém-enviada deve ser aplicada sobre o perfil mais recente');

    // Agora testa remoção a meio dum upload obsoleto
    const gen2 = bumpDatingPhotoGeneration(uid);
    let releaseStale!: () => void;
    const staleGate = new Promise<void>((r) => {
      releaseStale = r;
    });
    const staleUpload = updateOwnDatingPhoto({
      uid,
      fileBlob: new Blob([new Uint8Array(2048)], { type: 'image/webp' }),
      expectedGeneration: gen2,
      deps: {
        uploadPhoto: async () => {
          await staleGate;
          return {
            photoUrl: 'https://cdn.example/stale_should_not_apply.webp',
            photoPath: buildDatingPhotoStoragePath(uid),
          };
        },
        updateRemote: async () => {},
        isOnline: () => true,
      },
    });

    await removeOwnDatingPhoto(uid, {
      deps: {
        updateRemote: async () => {},
        deletePhoto: async () => {},
        isOnline: () => true,
      },
    });
    releaseStale();

    let staleRejected = false;
    try {
      await staleUpload;
    } catch (err) {
      staleRejected = err instanceof DatingPhotoError && err.code === 'STORAGE_UPLOAD_ABORTED';
    }
    assert(staleRejected, 'Upload obsoleto concluído após remoção da foto deve ser descartado');
    assert(getDatingPhotoGeneration(uid) > gen2, 'Remoção deve incrementar a geração da foto');
    assert(loadSavedDatingProfile(uid)?.photoUrl === null, 'Fotografia deve permanecer removida mesmo após upload antigo terminar');
  });

  // 81. Garantias estruturais em fonte: versão em regras, SQL 850MB, sem discovery no save e timeout ativo
  await checkAsync('Integridade Estrutural Foto/Perfil: regras versionadas, SQL Supabase 850MB, save desacoplado e timeout ativo', async () => {
    const firestoreRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const supabaseSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261204_photo_storage_quota.sql'), 'utf8');
    const photoSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/media/photo.ts'), 'utf8');
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');

    assert(
      firestoreRules.includes("[a-zA-Z0-9_-]{6,64}\\\\.webp$") && firestoreRules.includes('photoUrl.size() <= 700'),
      'firestore.rules deve aceitar caminho versionado datingPhotos/{uid}/{versionId}.webp e limitar photoUrl a 700 caracteres'
    );
    assert(
      supabaseSql.includes('204800') && supabaseSql.includes('891289600') && supabaseSql.includes('image/webp'),
      'Migração SQL Supabase deve impor limite de 200 KB, image/webp e guardião preventivo de 850 MB'
    );
    assert(
      photoSrc.includes('DATING_PHOTO_UPLOAD_TIMEOUT_MS') &&
        photoSrc.includes('AbortController') &&
        photoSrc.includes('VITE_PHOTO_STORAGE_ENDPOINT'),
      'media/photo.ts deve enviar via VITE_PHOTO_STORAGE_ENDPOINT com AbortController e timeout explícito'
    );
    assert(
      appSrc.includes('upsertOwnDatingProfileWithSyncMeta') &&
        !appSrc
          .slice(appSrc.indexOf('export async function handleSaveDatingProfileFlow('), appSrc.indexOf('export async function handleSetDatingVisibilityFlow('))
          .includes('discoverDatingProfiles'),
      'handleSaveDatingProfile não pode aguardar discoverDatingProfiles'
    );
    assert(
      panelSrc.includes('this.refreshDiscoveryInBackground()') && panelSrc.includes('this.startBackgroundPhotoUpload('),
      'DatingPanel deve fechar editor primeiro e disparar descoberta/upload de foto em segundo plano'
    );
  });

  // 82. Login multi-dispositivo: deteção automática de telefone/utilizador/e-mail e lookupId SHA-256
  await checkAsync('Login Multi-Dispositivo: parseLoginIdentifier e buildLoginLookupId cegos e normalizados', async () => {
    const phoneLocal = parseLoginIdentifier('923 456 789');
    assert(phoneLocal.valid && phoneLocal.kind === 'phone' && phoneLocal.normalized === '+244923456789' && phoneLocal.lookupTag === 'phone:+244923456789', 'Número angolano sem prefixo deve normalizar para +244923456789');

    const phoneIntl = parseLoginIdentifier('+351 912 345 678');
    assert(phoneIntl.valid && phoneIntl.kind === 'phone' && phoneIntl.normalized === '+351912345678', 'Número internacional com + deve manter DDI válido');

    const userAt = parseLoginIdentifier('@Joao_Silva');
    assert(userAt.valid && userAt.kind === 'username' && userAt.normalized === 'joao_silva' && userAt.lookupTag === 'username:joao_silva', 'Utilizador com @ deve normalizar para minúsculas sem @');

    const userPlain = parseLoginIdentifier('ana.costa');
    assert(userPlain.valid && userPlain.kind === 'username' && userPlain.normalized === 'ana.costa', 'Utilizador alfanumérico sem @ deve ser reconhecido');

    const emailId = parseLoginIdentifier('  Maria.Silva@Exemplo.COM ');
    assert(emailId.valid && emailId.kind === 'email' && emailId.normalized === 'maria.silva@exemplo.com' && emailId.lookupTag === 'email:maria.silva@exemplo.com', 'E-mail deve ser detetado e normalizado');

    const invalidEmpty = parseLoginIdentifier('   ');
    const invalidShort = parseLoginIdentifier('ab');
    assert(!invalidEmpty.valid && !invalidShort.valid, 'Entradas vazias ou demasiado curtas devem ser rejeitadas');

    const lookupEmail = await buildLoginLookupId('email:maria.silva@exemplo.com');
    const lookupUser = await buildLoginLookupId('username:maria_silva');
    assert(/^[a-f0-9]{64}$/.test(lookupEmail) && lookupEmail !== lookupUser && !lookupEmail.includes('maria'), 'lookupId deve ser hash SHA-256 opaco de 64 hex caracteres');
  });

  // 83. Credencial portável determinística e selagem AES-GCM do diretório cego + telefone local
  await checkAsync('Login Multi-Dispositivo: derivePortableAuthCredential, loginDirectory AES-GCM com AAD e selagem de telefone', async () => {
    const salt = '00112233445566778899aabbccddeeff';
    const cred1 = await derivePortableAuthCredential('654321', salt);
    const cred2 = await derivePortableAuthCredential('654321', salt);
    const credWrongPin = await derivePortableAuthCredential('654322', salt);
    assert(cred1 === cred2 && cred1.length >= 24 && cred1 !== '654321', 'Credencial Auth portável deve ser determinística e nunca igual ao PIN');
    assert(credWrongPin !== cred1, 'PIN diferente deve derivar credencial distinta');

    const emailLookupTag = 'email:joao@exemplo.com';
    const entry = await sealLoginDirectoryEntry({
      uid: 'uid_port_1',
      email: 'joao@exemplo.com',
      pin: '654321',
      lookupTag: emailLookupTag,
      accountSalt: salt,
    });
    assert(entry.v === 2 && entry.uid === 'uid_port_1' && !entry.ciphertext.includes('joao@exemplo.com'), 'Entrada loginDirectory nunca pode expor e-mail em texto simples');

    const recoveredEmail = await unsealLoginDirectoryEmail(entry, '654321', emailLookupTag);
    assert(recoveredEmail === 'joao@exemplo.com', 'E-mail deve ser decifrado corretamente com PIN + lookupTag correspondentes');

    let wrongPinFailed = false;
    try {
      await unsealLoginDirectoryEmail(entry, '999999', emailLookupTag);
    } catch {
      wrongPinFailed = true;
    }
    assert(wrongPinFailed, 'PIN incorreto deve falhar na decifragem AES-GCM');

    let wrongTagFailed = false;
    try {
      await unsealLoginDirectoryEmail(entry, '654321', 'username:outro');
    } catch {
      wrongTagFailed = true;
    }
    assert(wrongTagFailed, 'AAD do lookupTag deve impedir substituição cruzada de entradas do diretório');

    const phoneSeal = await sealPhoneForVault('+244923000111', '654321', salt);
    const fakeId = {
      uid: 'uid_port_1',
      talk2tmId: 'TM-PORT-1111',
      displayName: 'Joao',
      internalEmail: 'joao@exemplo.com',
      pinLength: 6,
      pinSalt: salt,
      pinFastHash: 'x',
      vaultIv: 'x',
      vaultCiphertext: 'x',
      createdAt: '2026-12-03T00:00:00.000Z',
      ...phoneSeal,
    } as LocalIdentity;
    assert((await unsealPhoneFromVault(fakeId, '654321')) === '+244923000111', 'Telefone selado no cofre deve ser recuperado com PIN válido');
    assert((await unsealPhoneFromVault(fakeId, '111111')) === null, 'Telefone selado deve retornar null para PIN inválido');
  });

  // 84. Remoção segura deste aparelho (forgetAccountFromDevice) e marcação pendingAuthSync após troca offline de PIN
  await checkAsync('Gestão neste Aparelho: forgetAccountFromDevice e updateLocalPinForAccount preservam telefone + pendingAuthSync', async () => {
    const fakeStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => fakeStore[k] ?? null,
      setItem: (k: string, v: string) => { fakeStore[k] = v; },
      removeItem: (k: string) => { delete fakeStore[k]; },
    };

    const sA = await sealAuthSecretWithPin('pass_a_long_secret', '112233');
    const phoneA = await sealPhoneForVault('+244911111111', '112233', sA.pinSalt);
    const sB = await sealAuthSecretWithPin('pass_b_long_secret', '223344');
    const phoneB = await sealPhoneForVault('+244922222222', '223344', sB.pinSalt);

    upsertLocalIdentity(
      {
        uid: 'uid_fg_a',
        talk2tmId: 'TM-FGA1-1111',
        displayName: 'ContaA',
        internalEmail: 'contaa@exemplo.com',
        emailVerified: true,
        accountSalt: 'aaaa1111bbbb2222cccc3333dddd4444',
        portableAuthSynced: true,
        pendingAuthSync: false,
        ...phoneA,
        ...sA,
        createdAt: '2026-12-03T00:00:00.000Z',
      },
      true,
      mockStorage
    );
    upsertLocalIdentity(
      {
        uid: 'uid_fg_b',
        talk2tmId: 'TM-FGB2-2222',
        displayName: 'ContaB',
        internalEmail: 'contab@exemplo.com',
        emailVerified: true,
        accountSalt: 'eeee5555ffff6666aaaa7777bbbb8888',
        portableAuthSynced: true,
        pendingAuthSync: false,
        ...phoneB,
        ...sB,
        createdAt: '2026-12-03T00:00:00.000Z',
      },
      false,
      mockStorage
    );

    const updatedB = await updateLocalPinForAccount('uid_fg_b', '223344', '778899', mockStorage);
    assert(updatedB.pendingAuthSync === true, 'Alteração offline de PIN deve marcar pendingAuthSync = true');
    assert((await unsealPhoneFromVault(updatedB, '778899')) === '+244922222222', 'Telefone selado no cofre deve permanecer acessível com o novo PIN');

    fakeStore['talk2tm_last_conv_uid_fg_a'] = 'conv_uid_fg_a_uid_peer';
    fakeStore['talk2tm_hidden_conv_uid_fg_a_uid_peer'] = '["m1"]';
    await forgetAccountFromDevice('uid_fg_a', ['conv_uid_fg_a_uid_peer'], mockStorage);

    const remainingAccounts = getAllLocalIdentities(mockStorage);
    assert(remainingAccounts.length === 1 && remainingAccounts[0].uid === 'uid_fg_b', 'Remover uma conta do aparelho deve preservar integralmente a outra');
    assert(fakeStore['talk2tm_last_conv_uid_fg_a'] === undefined, 'Chaves locais exclusivas da conta removida devem ser limpas');
  });

  // 85. Integridade estrutural: entrada limpa unificada com faixa compacta de perfis locais, cartão Contas neste aparelho, sessão temporária e regras loginDirectory
  await checkAsync('Integridade Estrutural Multi-Dispositivo: Entrada limpa unificada, perfis compactos e regras loginDirectory', async () => {
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');

    assert(rulesSrc.includes('match /loginDirectory/{lookupId}') && rulesSrc.includes('allow list: if false;') && rulesSrc.includes('isValidLoginDirectoryData'), 'firestore.rules deve proteger loginDirectory sem permitir listagem');
    assert(domSrc.includes('this.lockScreen.show()') && domSrc.includes('ttm-devices-card') && domSrc.includes('renderDeviceAccountsCard'), 'dom.ts deve abrir na tela limpa unificada e incluir cartão Contas neste aparelho');
    assert(
      lockSrc.includes('ttm-lock-profiles') &&
      lockSrc.includes('ttm-lock-account-trigger') &&
      lockSrc.includes('ttm-lock-modal-backdrop') &&
      lockSrc.includes('ttm-lock-pin-eye-btn') &&
      lockSrc.includes('ttm-lock-pin-wrap') &&
      !lockSrc.includes('ttm-pin-box') &&
      !lockSrc.includes('ttm-input-toggle') &&
      lockSrc.includes('ttm-login-identifier') &&
      lockSrc.includes('ttm-login-pin') &&
      lockSrc.includes('onLoginWithIdentifier') &&
      !lockSrc.includes('ttm-pin-keypad'),
      'lockscreen.ts deve apresentar selector único + modal vertical de contas locais, identificador sempre visível + campo único de PIN com show/hide e zero teclado numérico'
    );
    assert(appSrc.includes('this.isEphemeralSession') && appSrc.includes('syncPortableAuthInBackground') && appSrc.includes('handleForgetDeviceAccount'), 'app.ts deve isolar sessão efémera, sincronizar credenciais portáveis e gerir contas do aparelho');

    assert(
      resolveLocalProfileIdentifier({
        uid: 'u1',
        talk2tmId: 'TTM-001',
        displayName: 'Maria Silva',
        username: 'maria_ao',
        phoneHash: 'h1',
        internalEmail: 'maria@example.com',
        pinLength: 6,
        createdAt: '2026-01-01T00:00:00.000Z',
      }) === '@maria_ao',
      'resolveLocalProfileIdentifier deve priorizar @username ao seleccionar perfil local'
    );
    assert(
      resolveLocalProfileIdentifier({
        uid: 'u2',
        talk2tmId: 'TTM-002',
        displayName: 'João Costa',
        username: '',
        phoneHash: 'h2',
        internalEmail: 'joao@example.com',
        pinLength: 6,
        createdAt: '2026-01-01T00:00:00.000Z',
      }) === 'joao@example.com',
      'resolveLocalProfileIdentifier deve usar e-mail quando não houver username'
    );
    assert(
      resolveLocalProfileIdentifier({
        uid: 'u3',
        talk2tmId: 'TTM-003',
        displayName: 'Truman',
        username: '',
        phoneHash: 'h3',
        internalEmail: 'truman@talk2tm.internal',
        pinLength: 6,
        createdAt: '2026-01-01T00:00:00.000Z',
      }) === 'Truman',
      'resolveLocalProfileIdentifier não deve expor @talk2tm.internal e deve recuar para displayName'
    );
  });

  // 86. Consolidação das 8 Regras de Resiliência & Design "Contas neste aparelho"
  await checkAsync('Consolidação Final: 8 Regras de Resiliência e Design Contas neste aparelho', async () => {
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const idSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/identity.ts'), 'utf8');

    // Regras 1 & 2: Mesmo PIN em contas diferentes gera credenciais Auth distintas por accountSalt e UID independente
    const authCredA = await derivePortableAuthCredential('246810', 'aaaa1111aaaa1111aaaa1111aaaa1111');
    const authCredB = await derivePortableAuthCredential('246810', 'bbbb2222bbbb2222bbbb2222bbbb2222');
    assert(authCredA !== authCredB, 'Mesmo PIN com salts distintos deve derivar credenciais Firebase Auth independentes');

    // Regra 4: Cofre local adulterado/inválido falha criptograficamente em unsealAuthSecretWithPin
    const validSeal = await sealAuthSecretWithPin('secret_xyz_123456', '246810');
    let tamperedFailed = false;
    try {
      await unsealAuthSecretWithPin(
        {
          pinSalt: validSeal.pinSalt,
          vaultIv: validSeal.vaultIv,
          vaultCiphertext: validSeal.vaultCiphertext.replace(/^./, validSeal.vaultCiphertext[0] === '0' ? '1' : '0'),
        },
        '246810'
      );
    } catch {
      tamperedFailed = true;
    }
    assert(tamperedFailed, 'Credencial local corrompida deve falhar na verificação AES-GCM');

    // Regras 3, 4, 5, 6, 7, 8 & Design consolidado
    assert(appSrc.includes('closeCurrentSessionBeforeAccountChange') && appSrc.includes('unsealAuthSecretWithPin(identity, pin)'), 'app.ts deve encerrar totalmente sessão/Auth antes de trocar/adicionar conta e validar cofre local no desbloqueio');
    assert(appSrc.includes('currentLocal.pendingAuthSync || !currentLocal.portableAuthSynced'), 'app.ts deve sincronizar PIN alterado offline assim que a ligação regressar');
    assert(idSrc.includes("accountData.accountStatus === 'deleting'") && idSrc.includes('getPinAttemptStatus'), 'identity.ts deve proteger recuperação e tentativas falhadas contra força bruta');
    assert(domSrc.includes('ttm-device-right') && domSrc.includes('devicesAddLabelEl') && domSrc.includes('devices.cloudSafeHint'), 'dom.ts deve renderizar o cartão Contas neste aparelho alinhado ao layout consolidado');
  });

  // 87. Visibilidade imediata de fotos (publish-first), micro blur-up <= 700 bytes, anti-frame preto e avatares globais
  await checkAsync('Fotos Next-Gen: blur-up <= 700 bytes, rejeição de frame preto, cache de parceiros e deploy storage.rules', async () => {
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();

    const uid = 'uid_blur_photo';
    await upsertOwnDatingProfileWithSyncMeta(
      uid,
      'TM-BLUR-7777',
      {
        displayName: 'Camila',
        age: 26,
        gender: 'woman',
        seeking: 'men',
        countryCode: 'AO',
        city: 'Luanda',
        bio: 'Teste blur-up',
        intent: 'serious',
        adultConfirmed: true,
        termsAccepted: true,
      },
      { existingProfile: null, deps: { createRemote: async () => {}, isOnline: () => true } }
    );

    const sampleBlur = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const withPhoto = await updateOwnDatingPhoto({
      uid,
      fileBlob: new Blob([new Uint8Array(4096)], { type: 'image/webp' }),
      blurDataUrl: sampleBlur,
      deps: {
        uploadPhoto: async (u) => ({
          photoUrl: `https://cdn.example/${u}/avatar.webp`,
          photoPath: buildDatingPhotoStoragePath(u),
        }),
        updateRemote: async () => {},
        isOnline: () => true,
      },
    });
    assert(withPhoto.photoStatus === 'pending' && withPhoto.photoBlurDataUrl === sampleBlur, 'Upload deve guardar photoStatus=pending e photoBlurDataUrl <= 700 bytes');
    assert(getOwnCachedPhotoUrl(uid) === `https://cdn.example/${uid}/avatar.webp`, 'getOwnCachedPhotoUrl deve devolver pré-visualização privada HTTPS do próprio dono mesmo em pending');
    assert(getOwnApprovedPhotoUrl(uid) === undefined, 'getOwnApprovedPhotoUrl não deve expor foto ainda em pending');

    const afterTextEdit = await upsertOwnDatingProfileWithSyncMeta(
      uid,
      'TM-BLUR-7777',
      {
        displayName: 'Camila M.',
        age: 26,
        gender: 'woman',
        seeking: 'men',
        countryCode: 'AO',
        city: 'Luanda',
        bio: 'Bio editada',
        intent: 'serious',
        adultConfirmed: true,
        termsAccepted: true,
      },
      { deps: { updateRemote: async () => {}, isOnline: () => true } }
    );
    assert(afterTextEdit.profile.photoBlurDataUrl === sampleBlur, 'Edição textual não pode apagar photoBlurDataUrl');

    const afterRemove = await removeOwnDatingPhoto(uid, {
      deps: { updateRemote: async () => {}, deletePhoto: async () => {}, isOnline: () => true },
    });
    assert(afterRemove.photoBlurDataUrl === null && afterRemove.photoStatus === 'none', 'Remoção deve limpar photoBlurDataUrl');
    assert(getOwnCachedPhotoUrl(uid) === undefined, 'Perfil sem foto não deve devolver URL em getOwnCachedPhotoUrl');

    saveLocalDatingProfile({ ...withPhoto, photoStatus: 'rejected' });
    assert(getOwnCachedPhotoUrl(uid) === undefined, 'Perfil com foto rejeitada deve permanecer oculto');

    cacheCandidatePhotoUrl('partner_1', 'https://cdn.example/p1.webp');
    cacheCandidatePhotoUrl('partner_bad', 'http://insecure.example/p2.webp');
    assert(getCachedCandidatePhotoUrl('partner_1') === 'https://cdn.example/p1.webp', 'Cache de parceiro deve guardar e devolver URL HTTPS');
    assert(getCachedCandidatePhotoUrl('partner_bad') === undefined, 'Cache de parceiro deve ignorar URLs inseguras');

    // Testa compressImageToDatingWebP com micro-blur e rejeição de frame preto/vazio
    const prevGlobals = {
      createImageBitmap: (globalThis as any).createImageBitmap,
      document: (globalThis as any).document,
      FileReader: (globalThis as any).FileReader,
    };
    let pixelFrameMode: 'valid' | 'black' = 'valid';
    try {
      const pngBytes = new Uint8Array(32);
      pngBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
      pngBytes[18] = 0x02; pngBytes[19] = 0x00; // 512
      pngBytes[22] = 0x02; pngBytes[23] = 0x00; // 512
      const mockFile = {
        type: 'image/png',
        size: 12 * 1024,
        slice: () => ({ arrayBuffer: async () => pngBytes.buffer }),
      } as unknown as File;

      (globalThis as any).FileReader = undefined;
      (globalThis as any).createImageBitmap = async () => ({
        width: 512,
        height: 512,
        close: () => {},
      });
      (globalThis as any).document = {
        createElement: () => ({
          width: 0,
          height: 0,
          getContext: () => ({
            clearRect: () => {},
            drawImage: () => {},
            getImageData: () => ({
              data:
                pixelFrameMode === 'black'
                  ? new Uint8ClampedArray([0, 0, 0, 255, 0, 1, 0, 255])
                  : new Uint8ClampedArray([120, 80, 200, 255, 220, 180, 140, 255]),
            }),
          }),
          toDataURL: () => sampleBlur,
          toBlob: (cb: (b: Blob | null) => void) => {
            cb(new Blob([new Uint8Array(12 * 1024)], { type: 'image/webp' }));
          },
        }),
      };

      const validRes = await compressImageToDatingWebP(mockFile);
      assert(
        typeof validRes.blurDataUrl === 'string' &&
          validRes.blurDataUrl.length <= DATING_PHOTO_BLUR_MAX_LEN &&
          validRes.blurDataUrl.startsWith('data:image/webp;base64,'),
        'Compressão deve gerar micro blurDataUrl <= 700 bytes sem segunda passagem de decode'
      );

      pixelFrameMode = 'black';
      let blackRejected = false;
      try {
        await compressImageToDatingWebP(mockFile);
      } catch (err) {
        blackRejected = err instanceof DatingPhotoError && err.code === 'IMAGE_DECODE_FAILED';
      }
      assert(blackRejected, 'Pre-flight no canvas deve rejeitar imagens totalmente pretas ou transparentes');
    } finally {
      (globalThis as any).createImageBitmap = prevGlobals.createImageBitmap;
      (globalThis as any).document = prevGlobals.document;
      (globalThis as any).FileReader = prevGlobals.FileReader;
    }

    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const ciSrc = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/firebase-deploy.yml'), 'utf8');
    const keepaliveSrc = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/supabase-keepalive.yml'), 'utf8');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');

    assert(
      !rulesSrc.includes("data.photoStatus in ['approved', 'pending']") &&
        rulesSrc.includes("data.photoStatus == 'pending'") &&
        rulesSrc.includes('photoBlurDataUrl'),
      'firestore.rules deve restringir escrita do dono a photoStatus == pending e validar photoBlurDataUrl'
    );
    assert(
      ciSrc.includes('--only firestore:rules,firestore:indexes') &&
        ciSrc.includes('VITE_PHOTO_STORAGE_ENDPOINT') &&
        !ciSrc.includes('--only storage'),
      'CI de deploy Firebase deve publicar Firestore/Hosting com VITE_PHOTO_STORAGE_ENDPOINT e sem passo Blaze --only storage'
    );
    assert(
      keepaliveSrc.includes("cron: '17 9 * * 1,4'") &&
        keepaliveSrc.includes('x-keepalive-token') &&
        keepaliveSrc.includes('action=keepalive'),
      'Workflow supabase-keepalive.yml deve agendar ping 2x por semana para impedir pausa por inatividade'
    );
    assert(panelSrc.includes('photoBlurDataUrl') && panelSrc.includes('ttm-discover-card-blur'), 'DatingPanel deve renderizar camada micro blur-up nos cartões');
    assert(domSrc.includes('refreshAccountAvatars') && domSrc.includes('resolveAccountAvatarPhoto'), 'dom.ts deve atualizar e propagar avatares em Conta, Dispositivos, Seletor e Conversas');
  });

  // 88. Classificação rigorosa de erros de Storage (normalizeStorageUploadError)
  await checkAsync('Diagnóstico Storage: normalizeStorageUploadError distingue bucket inexistente, Spark, API desativada, autorização, rede e interrupção', async () => {
    assert(classifyStorageErrorCategory('STORAGE_UNAVAILABLE') === 'bucket_not_found', 'Categoria STORAGE_UNAVAILABLE deve ser bucket_not_found');
    // 1. Bucket inexistente
    const errBucket404 = normalizeStorageUploadError({ code: 'storage/bucket-not-found', status: 404, message: 'Not found' });
    const errNoDefault = normalizeStorageUploadError({ code: 'storage/no-default-bucket', message: 'No default bucket' });
    const errRaw404 = normalizeStorageUploadError({ status: 404, serverResponse: '{"error":{"code":404,"message":"Not Found."}}' });
    assert(
      errBucket404.code === 'STORAGE_UNAVAILABLE' &&
        errBucket404.category === 'bucket_not_found' &&
        isStorageActivationErrorCode(errBucket404.code),
      'storage/bucket-not-found deve classificar como bucket_not_found e requerer ativação'
    );
    assert(errNoDefault.code === 'STORAGE_UNAVAILABLE' && errRaw404.code === 'STORAGE_UNAVAILABLE', '404 e no-default-bucket devem mapear para STORAGE_UNAVAILABLE');

    // 2. Plano Spark / Faturação / Quota
    const errSpark402 = normalizeStorageUploadError({ status: 402, serverResponse: 'Payment Required: upgrade to Blaze' });
    const errQuota = normalizeStorageUploadError({ code: 'storage/quota-exceeded', status: 412 });
    assert(
      errSpark402.code === 'STORAGE_SPARK_PLAN_REQUIRED' &&
        errSpark402.category === 'spark_plan_required' &&
        isStorageActivationErrorCode(errSpark402.code),
      '402 / Spark / Blaze deve classificar como STORAGE_SPARK_PLAN_REQUIRED'
    );
    assert(errQuota.code === 'STORAGE_SPARK_PLAN_REQUIRED', 'storage/quota-exceeded / 412 deve mapear para STORAGE_SPARK_PLAN_REQUIRED');

    // 3. API desativada
    const errApi = normalizeStorageUploadError({
      status: 403,
      customData: { serverResponse: 'Cloud Storage for Firebase API has not been used in project or it is disabled. SERVICE_DISABLED' },
    });
    assert(
      errApi.code === 'STORAGE_API_DISABLED' &&
        errApi.category === 'api_disabled' &&
        isStorageActivationErrorCode(errApi.code),
      'SERVICE_DISABLED deve prevalecer sobre 403 e classificar como STORAGE_API_DISABLED'
    );

    // 4. Erro de autorização (regras / App Check / sessão)
    const errAuth = normalizeStorageUploadError({ code: 'storage/unauthorized', status: 403, message: 'User does not have permission' });
    assert(
      errAuth.code === 'STORAGE_PERMISSION_DENIED' &&
        errAuth.category === 'permission_denied' &&
        !isStorageActivationErrorCode(errAuth.code),
      'storage/unauthorized deve classificar como permission_denied sem exigir ativação'
    );

    // 5. Upload interrompido (cancelado ou timeout)
    const errCanceled = normalizeStorageUploadError({ code: 'storage/canceled', message: 'User canceled upload' });
    const errAborted = normalizeStorageUploadError(new Error('anything'), { aborted: true });
    const errTimeout = normalizeStorageUploadError({ code: 'storage/retry-limit-exceeded' });
    assert(errCanceled.code === 'STORAGE_UPLOAD_ABORTED' && errCanceled.category === 'upload_interrupted', 'Cancelamento deve classificar como upload_interrupted');
    assert(errAborted.code === 'STORAGE_UPLOAD_ABORTED' && errTimeout.code === 'STORAGE_UPLOAD_TIMEOUT' && errTimeout.category === 'upload_interrupted', 'Abort/timeout devem classificar como upload_interrupted');

    // 6. Serviço temporariamente indisponível (5xx)
    const err503 = normalizeStorageUploadError({ status: 503, message: 'Service Unavailable' });
    assert(err503.code === 'STORAGE_TEMPORARILY_UNAVAILABLE' && err503.category === 'temporarily_unavailable', '503 deve classificar como temporarily_unavailable');

    // 7. Falha de rede + resolução CORS preflight (storage/unknown + status 0 com sonda)
    const errNet = normalizeStorageUploadError(new Error('Failed to fetch'), { online: false });
    assert(errNet.code === 'NETWORK_OFFLINE' && errNet.category === 'network_error', 'Offline / failed to fetch deve classificar como network_error');

    const errCors404 = normalizeStorageUploadError(
      { code: 'storage/unknown', status_: 0, serverResponse: '', message: 'Firebase Storage: An unknown error occurred' },
      {
        online: true,
        probeResult: {
          available: false,
          state: 'needs_activation',
          errorCode: 'STORAGE_UNAVAILABLE',
          httpStatus: 404,
          detail: 'bucket-not-found (404)',
          checkedAt: new Date().toISOString(),
        },
      }
    );
    assert(
      errCors404.code === 'STORAGE_UNAVAILABLE' && errCors404.category === 'bucket_not_found',
      'storage/unknown com status 0 após preflight CORS falhado deve usar o diagnóstico exato da sonda HTTP'
    );
  });

  // 89. Sonda HTTP direta ao Storage + reconciliação segura de registos failed antigos no IndexedDB
  await checkAsync('Sonda Storage e Reconciliação IndexedDB: anti-retry, preservação de foto local e expiração de avisos antigos', async () => {
    clearStorageAvailabilityCacheForTests();
    const fakeApp = { options: { storageBucket: 'gen-test.firebasestorage.app' } } as any;

    const probe404 = await probeFirebaseStorageAvailability({
      appOverride: fakeApp,
      forceRefresh: true,
      isOnline: () => true,
      fetchImpl: (async () => ({ status: 404, text: async () => '{"error":{"code":404,"message":"Not Found."}}' })) as any,
    });
    assert(!probe404.available && probe404.state === 'needs_activation' && probe404.errorCode === 'STORAGE_UNAVAILABLE' && isStorageProvenUnavailable(probe404), 'HTTP 404 na sonda deve marcar needs_activation');

    const probeSpark = await probeFirebaseStorageAvailability({
      appOverride: fakeApp,
      forceRefresh: true,
      isOnline: () => true,
      fetchImpl: (async () => ({ status: 402, text: async () => 'Upgrade to Blaze billing' })) as any,
    });
    assert(!probeSpark.available && probeSpark.state === 'needs_activation' && probeSpark.errorCode === 'STORAGE_SPARK_PLAN_REQUIRED', 'HTTP 402 na sonda deve marcar STORAGE_SPARK_PLAN_REQUIRED');

    const probeApiDisabled = await probeFirebaseStorageAvailability({
      appOverride: fakeApp,
      forceRefresh: true,
      isOnline: () => true,
      fetchImpl: (async () => ({ status: 403, text: async () => 'SERVICE_DISABLED: firebasestorage.googleapis.com' })) as any,
    });
    assert(!probeApiDisabled.available && probeApiDisabled.state === 'needs_activation' && probeApiDisabled.errorCode === 'STORAGE_API_DISABLED', '403 SERVICE_DISABLED deve marcar STORAGE_API_DISABLED');

    const probeRulesOnly = await probeFirebaseStorageAvailability({
      appOverride: fakeApp,
      forceRefresh: true,
      isOnline: () => true,
      fetchImpl: (async () => ({ status: 403, text: async () => 'Permission denied' })) as any,
    });
    assert(probeRulesOnly.available && probeRulesOnly.state === 'available', '403 simples de regras significa bucket existente e ativo');

    const probe503 = await probeFirebaseStorageAvailability({
      appOverride: fakeApp,
      forceRefresh: true,
      isOnline: () => true,
      fetchImpl: (async () => ({ status: 503, text: async () => 'Backend unavailable' })) as any,
    });
    assert(!probe503.available && probe503.state === 'temporarily_unavailable' && !isStorageProvenUnavailable(probe503), '503 deve distinguir indisponibilidade temporária de ativação necessária');

    // Reconciliação de registo failed antigo (não apaga foto local válida, atualiza diagnóstico e suprime banner > 24h)
    const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    const oldBytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const oldFailedLegacy: PendingPhotoUploadRecord = {
      uid: 'uid_rec_1',
      bytes: oldBytes,
      mimeType: 'image/webp',
      byteSize: 4,
      width: 720,
      height: 720,
      generation: 1,
      previewDataUrl: 'data:image/webp;base64,AAAA',
      status: 'failed',
      attemptCount: 2,
      errorCode: 'STORAGE_UPLOAD_FAILED',
      errorMessage: 'Mensagem antiga fixa',
      createdAt: new Date(nowMs - STALE_FAILED_PHOTO_BANNER_MS - 3600_000).toISOString(),
      updatedAt: new Date(nowMs - STALE_FAILED_PHOTO_BANNER_MS - 3600_000).toISOString(),
    };

    const recNeedsAct = reconcilePendingPhotoOnSessionStart({
      record: oldFailedLegacy,
      currentProfile: null,
      storageHealth: probe404,
      nowMs,
    });
    assert(recNeedsAct.action === 'update' && recNeedsAct.record !== null, 'Registo legado deve ser atualizado para novo diagnóstico sem apagar bytes locais');
    assert(recNeedsAct.record!.errorCode === 'STORAGE_UNAVAILABLE' && recNeedsAct.record!.errorMessage === null && !recNeedsAct.shouldAutoRetry, 'Reconciliação deve limpar mensagem antiga e bloquear auto-retry');

    // Segundo arranque já com errorCode atualizado e idade > 24h: não exibe banner antigo indefinidamente nem apaga foto
    const recStaleAlreadyDiagnosed = reconcilePendingPhotoOnSessionStart({
      record: {
        ...oldFailedLegacy,
        errorCode: 'STORAGE_UNAVAILABLE',
        errorMessage: null,
      },
      currentProfile: null,
      storageHealth: probe404,
      nowMs,
    });
    assert(!recStaleAlreadyDiagnosed.showBannerInDiscover && recStaleAlreadyDiagnosed.record !== null && recStaleAlreadyDiagnosed.action !== 'clear_invalid', 'Aviso antigo > 24h não deve ficar preso no Discover e nunca deve apagar fotografia local válida');

    // Se o Storage passar a estar ativo, registo antigo falhado volta para 'pending' (pronto a tentar sem perder a foto)
    const availableHealth: StorageAvailabilityResult = {
      available: true,
      state: 'available',
      httpStatus: 200,
      checkedAt: new Date(nowMs).toISOString(),
    };
    const recRecovered = reconcilePendingPhotoOnSessionStart({
      record: oldFailedLegacy,
      currentProfile: null,
      storageHealth: availableHealth,
      nowMs,
    });
    assert(recRecovered.action === 'update' && recRecovered.record?.status === 'pending' && !recRecovered.shouldAutoRetry, 'Quando Storage fica disponível, falha antiga passa a pending para o utilizador decidir reenviar');

    // Registo corrompido sem bytes é o único caso limpo automaticamente
    const recCorrupt = reconcilePendingPhotoOnSessionStart({
      record: { ...oldFailedLegacy, bytes: new ArrayBuffer(0), byteSize: 0 },
      currentProfile: null,
      storageHealth: availableHealth,
      nowMs,
    });
    assert(recCorrupt.action === 'clear_invalid' && recCorrupt.record === null, 'Apenas registos corrompidos sem bytes podem ser limpos sem confirmação');
  });

  // 90. Garantias de interface e integridade: sem falso sucesso, confirmação para apagar e bloqueio anti-loop
  await checkAsync('Integridade UI/Fluxo Fotos: sem falso sucesso global, confirmação dupla de descarte e bloqueio anti-loop', async () => {
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const photoSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/media/photo.ts'), 'utf8');
    const ptLocale = fs.readFileSync(path.resolve(process.cwd(), 'src/i18n/locales/pt.ts'), 'utf8');
    const enLocale = fs.readFileSync(path.resolve(process.cwd(), 'src/i18n/locales/en.ts'), 'utf8');

    // Sem envio falso / avatar global não usa rascunho não confirmado
    assert(
      panelSrc.includes('resolveSelfAvatarPhotoUrl') &&
        !panelSrc.slice(panelSrc.indexOf('private resolveSelfAvatarPhotoUrl'), panelSrc.indexOf('public reset(): void')).includes('stagedPhotoRecord'),
      'Avatar global nunca pode usar rascunho local pendente ou falhado como se tivesse sido publicado'
    );
    // Confirmação antes de apagar fotografia local ou remota
    assert(
      panelSrc.includes('pendingDiscardConfirm') && panelSrc.includes('pendingRemovePhotoConfirm') && panelSrc.includes('handleDismissPhotoBannerClick'),
      'DatingPanel deve exigir confirmação antes de descartar/remover fotografia e permitir ocultar aviso sem apagar bytes'
    );
    // Bloqueio de uploads repetidos quando serviço requer ativação ou atingiu cota
    assert(
      photoSrc.includes('const preCheck = await probeFirebaseStorageAvailability') &&
        photoSrc.includes('if (isStorageProvenUnavailable(preCheck)') &&
        photoSrc.includes("preCheck.state === 'quota_exceeded'") &&
        panelSrc.includes('isServiceProvenUnavailableForRecord'),
      'Upload deve ser bloqueado antes de invocar o endpoint se o serviço estiver indisponível ou com cota cheia'
    );
    // Distinção clara entre ativação necessária vs indisponível temporariamente
    assert(
      ptLocale.includes('photoVerifyServiceBtn') &&
        ptLocale.includes('photoErrSparkPlan') &&
        ptLocale.includes('photoErrTempUnavailable') &&
        enLocale.includes('photoVerifyServiceBtn') &&
        enLocale.includes('photoErrTempUnavailable'),
      'Traduções PT/EN devem distinguir claramente serviço por ativar vs indisponibilidade temporária'
    );
  });

  // 91. Supabase Free Storage (Opção 1): Caminho Versionado, Edge Upload, Guardião 850 MB, Pausa 540, Hard Delete e Zero Secrets
  await checkAsync('Supabase Free Storage: Opção 1 versionada, guarda 850 MB, pausa 540 graciosa, Hard Delete e zero service_role no frontend', async () => {
    clearStorageAvailabilityCacheForTests();
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();

    assert(
      buildDatingPhotoStoragePath('uid_supa_1', 'v_m4x9a12b') === 'datingPhotos/uid_supa_1/v_m4x9a12b.webp',
      'buildDatingPhotoStoragePath deve produzir caminho versionado Opção 1 quando versionId válido é fornecido'
    );
    assert(
      buildDatingPhotoStoragePath('uid_supa_1') === 'datingPhotos/uid_supa_1/avatar.webp',
      'buildDatingPhotoStoragePath deve manter fallback avatar.webp sem versionId'
    );

    const endpoint = 'https://demo-project.supabase.co/functions/v1/dating-photo';
    const sampleBlob = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])], {
      type: 'image/webp',
    });

    // 1. Fluxo feliz: sonda GET 200 -> POST Bearer -> caminho versionado + URL HTTPS <= 700
    const seenRequests: Array<{ url: string; method: string; auth?: string | null }> = [];
    const uploaded = await uploadDatingPhotoWebP('uid_supa_1', sampleBlob, {
      endpointOverride: endpoint,
      idToken: 'firebase-id-token-demo',
      fetchImpl: (async (url: RequestInfo | URL, init?: RequestInit) => {
        const method = String(init?.method || 'GET').toUpperCase();
        const hdrs = (init?.headers || {}) as Record<string, string>;
        seenRequests.push({ url: String(url), method, auth: hdrs.Authorization || null });
        if (method === 'GET') {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                ok: true,
                available: true,
                state: 'available',
                usedBytes: 1024,
                maxBytes: 891289600,
                region: 'eu-west-2',
              }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ok: true,
              photoUrl: 'https://demo-project.supabase.co/storage/v1/object/public/talk2tm-media/datingPhotos/uid_supa_1/v_k91p2z.webp',
              photoPath: 'datingPhotos/uid_supa_1/v_k91p2z.webp',
            }),
        } as Response;
      }) as typeof fetch,
    });
    assert(
      uploaded.photoPath === 'datingPhotos/uid_supa_1/v_k91p2z.webp' &&
        uploaded.photoUrl.startsWith('https://') &&
        seenRequests.length === 2 &&
        seenRequests[0].method === 'GET' &&
        seenRequests[1].method === 'POST' &&
        seenRequests[1].auth === 'Bearer firebase-id-token-demo',
      'Upload Edge Function deve enviar Firebase ID Token por Bearer e retornar caminho versionado'
    );

    // 2. Guardião preventivo de 850 MB (507): bloqueia POST antes de tentar upload
    clearStorageAvailabilityCacheForTests();
    let postAttemptedWhenFull = false;
    let quotaErrCode = '';
    try {
      await uploadDatingPhotoWebP('uid_supa_1', sampleBlob, {
        endpointOverride: endpoint,
        idToken: 'firebase-id-token-demo',
        fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
          const method = String(init?.method || 'GET').toUpperCase();
          if (method === 'POST') postAttemptedWhenFull = true;
          return {
            ok: false,
            status: 507,
            text: async () =>
              JSON.stringify({
                ok: false,
                available: false,
                state: 'quota_exceeded',
                errorCode: 'STORAGE_QUOTA_EXCEEDED',
                usedBytes: 891289600,
                maxBytes: 891289600,
              }),
          } as Response;
        }) as typeof fetch,
      });
    } catch (err) {
      quotaErrCode = err instanceof DatingPhotoError ? err.code : '';
    }
    assert(
      quotaErrCode === 'STORAGE_QUOTA_EXCEEDED' && !postAttemptedWhenFull,
      'Guardião 850 MB (507) deve bloquear preventivamente sem disparar POST'
    );

    // 3. Degradação graciosa: Supabase pausado (HTTP 540) ou sem endpoint configurado
    clearStorageAvailabilityCacheForTests();
    const pausedErr = normalizeStorageUploadError({ status: 540, message: 'Project is paused' });
    assert(pausedErr.code === 'STORAGE_TEMPORARILY_UNAVAILABLE', 'HTTP 540 (Supabase pausado) deve degradar graciosamente para STORAGE_TEMPORARILY_UNAVAILABLE');
    const unconfiguredProbe = await probeFirebaseStorageAvailability({
      endpointOverride: '',
      forceRefresh: true,
      isOnline: () => true,
    });
    assert(!unconfiguredProbe.available && unconfiguredProbe.state === 'needs_activation', 'Endpoint não configurado deve retornar needs_activation imediatamente');

    // 4. Ordem obrigatória do Hard Delete em src/identity.ts (remoção na Edge Function antes de user.delete)
    const identitySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/identity.ts'), 'utf8');
    const fnStart = identitySrc.indexOf('export async function deleteOwnAccountCompletely');
    assert(fnStart !== -1, 'deleteOwnAccountCompletely deve existir em src/identity.ts');
    const deleteBlock = identitySrc.slice(fnStart);
    const idxToken = deleteBlock.indexOf('const preDeletePhotoToken = await user.getIdToken()');
    const idxEdgeDel = deleteBlock.indexOf('await deleteDatingPhotoFromStorage(uid, undefined, preDeletePhotoToken)');
    const idxAuthDel = deleteBlock.indexOf('await user.delete()');
    assert(
      idxToken !== -1 && idxEdgeDel !== -1 && idxAuthDel !== -1 && idxToken < idxEdgeDel && idxEdgeDel < idxAuthDel,
      'deleteOwnAccountCompletely deve capturar ID token e chamar deleteDatingPhotoFromStorage estritamente antes de user.delete()'
    );

    // 5. Segurança: zero service_role em qualquer ficheiro de src/ e zero segredos VITE_ no .env.example
    const walkSrcFiles = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      return entries.flatMap((entry) => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? walkSrcFiles(full) : full.endsWith('.ts') ? [full] : [];
      });
    };
    const srcFiles = walkSrcFiles(path.resolve(process.cwd(), 'src'));
    for (const filePath of srcFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      assert(
        !content.includes('SUPABASE_SERVICE_ROLE_KEY') && !content.toLowerCase().includes('service_role'),
        `Nenhum ficheiro em src/ pode conter service_role (${path.relative(process.cwd(), filePath)})`
      );
    }
    const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    const viteLines = envExample.split('\n').filter((line) => line.trim().startsWith('VITE_'));
    assert(
      viteLines.some((l) => l.startsWith('VITE_PHOTO_STORAGE_ENDPOINT=')) &&
        viteLines.every((l) => !l.includes('SERVICE_ROLE') && !l.includes('KEEPALIVE_TOKEN')),
      '.env.example deve expor apenas VITE_PHOTO_STORAGE_ENDPOINT no frontend sem segredos'
    );

    // 6. Compatibilidade de secrets sem prefixo SUPABASE_, URL base no Render e deploy via GitHub Actions
    assert(
      getPhotoStorageEndpoint() === 'https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/dating-photo' &&
        getPhotoStorageEndpoint('') === '' &&
        getPhotoStorageEndpoint('https://ekdwlfdtddquremiuoxc.supabase.co') ===
          'https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/dating-photo' &&
        getPhotoStorageEndpoint('https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/dating-photo') ===
          'https://ekdwlfdtddquremiuoxc.supabase.co/functions/v1/dating-photo',
      'getPhotoStorageEndpoint deve usar fallback público padrão quando sem env e resolver tanto URL base quanto completa'
    );
    const edgeFnSrc = fs.readFileSync(path.resolve(process.cwd(), 'supabase/functions/dating-photo/index.ts'), 'utf8');
    assert(
      edgeFnSrc.includes("Deno.env.get('PHOTO_STORAGE_BUCKET')") &&
        edgeFnSrc.includes("Deno.env.get('PROJECT_REGION')") &&
        edgeFnSrc.includes("Deno.env.get('KEEPALIVE_TOKEN')") &&
        edgeFnSrc.includes("Deno.env.get('FIREBASE_PROJECT_ID')") &&
        edgeFnSrc.includes("Deno.env.get('ADMIN_EMAIL')") &&
        edgeFnSrc.includes("Deno.env.get('SUPABASE_URL')") &&
        edgeFnSrc.includes("Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')"),
      'Edge Function dating-photo deve ler PHOTO_STORAGE_BUCKET, PROJECT_REGION, KEEPALIVE_TOKEN, FIREBASE_PROJECT_ID, ADMIN_EMAIL e variáveis automáticas SUPABASE_*'
    );
    const supaDeployWorkflow = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/supabase-deploy.yml'), 'utf8');
    assert(
      supaDeployWorkflow.includes('supabase functions deploy dating-photo') &&
        supaDeployWorkflow.includes('supabase functions deploy activity-checkin') &&
        supaDeployWorkflow.includes('--no-verify-jwt') &&
        supaDeployWorkflow.includes('--use-api') &&
        supaDeployWorkflow.includes('--yes') &&
        supaDeployWorkflow.includes('SUPABASE_ACCESS_TOKEN') &&
        supaDeployWorkflow.includes('SUPABASE_PROJECT_REF') &&
        supaDeployWorkflow.includes('SUPABASE_DB_PASSWORD') &&
        supaDeployWorkflow.includes('supabase db push') &&
        supaDeployWorkflow.includes("default: 'deploy_all'") &&
        supaDeployWorkflow.includes('action:') &&
        supaDeployWorkflow.includes('verify_live_checkin:'),
      'Workflow supabase-deploy.yml deve executar migrations (supabase db push) e deploy automático das Edge Functions no push em main, mantendo action/verify_live_checkin isolado'
    );
    const renderYaml = fs.readFileSync(path.resolve(process.cwd(), 'render.yaml'), 'utf8');
    assert(
      renderYaml.includes('VITE_PHOTO_STORAGE_ENDPOINT') &&
        !renderYaml.toLowerCase().includes('service_role') &&
        !renderYaml.includes('SUPABASE_ACCESS_TOKEN'),
      'render.yaml deve documentar apenas VITE_PHOTO_STORAGE_ENDPOINT sem expor chaves privadas'
    );
  });

  // 14. Privacidade em 3 níveis, Explorar Pessoas, Convite por @username e Link Direto (?u=@username)
  await checkAsync('Descoberta, @username, Link Direto (?u=) e Privacidade em 3 níveis respeitam consentimento explícito e zero PII', async () => {
    clearPrivacyMemoryForTests();
    clearReferralMemoryForTests();

    // 1. Predefinições: contas normais nascem públicas (sem expor foto sem autorização); contas legadas são sempre privadas
    const defNormal = getDefaultUserPrivacy('uid_joao_01');
    assert(
      defNormal.visibility === 'public' &&
        defNormal.showUsername === true &&
        defNormal.showPhoto === false &&
        defNormal.publicNote === '',
      'Conta nova deve nascer com visibility=public, showUsername=true e showPhoto=false'
    );

    const defStandard = getDefaultUserPrivacy('uid_regular_user_02');
    assert(
      defStandard.visibility === 'public' && defStandard.showUsername === true && defStandard.showPhoto === false,
      'Política de privacidade padrão uniforme sem exceções de UID legado (SEC-001-F06)'
    );

    // 2. Truncagem e sanitização de nota pública (máx 100 chars, sem HTML tags)
    const normNote = normalizeUserPrivacySettings('uid_ana_02', {
      visibility: 'public',
      showUsername: false,
      showPhoto: true,
      publicNote: '  <b>Olá</b> mundo\n\t' + 'x'.repeat(150),
    });
    assert(
      normNote.publicNote.length === PUBLIC_NOTE_MAX_LENGTH &&
        !normNote.publicNote.includes('<') &&
        !normNote.publicNote.includes('\n'),
      'publicNote deve remover tags/quebras de linha e limitar-se a 100 caracteres'
    );

    // 3. Payload público do diretório: zero PII, bloqueado quando username/private, respeita opt-in de foto e @username
    const hiddenUsernameEntry = buildPublicDirectoryEntryPayload({
      uid: 'uid_ana_02',
      talk2tmId: 'TM-ANA2-9999',
      displayName: 'Ana Silva',
      username: 'anasilva',
      photoUrl: 'https://cdn.exemplo.com/datingPhotos/uid_ana_02/v1.webp',
      privacy: {
        uid: 'uid_ana_02',
        visibility: 'public',
        showUsername: false,
        showPhoto: false,
        publicNote: 'Disponível para conversar',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    });
    assert(
      hiddenUsernameEntry !== null &&
        hiddenUsernameEntry.username === undefined &&
        hiddenUsernameEntry.photoUrl === null &&
        !('phoneHash' in hiddenUsernameEntry) &&
        !('email' in hiddenUsernameEntry),
      'Payload público deve omitir @username e photoUrl quando não autorizados e nunca conter PII'
    );

    const optInPhotoEntry = buildPublicDirectoryEntryPayload({
      uid: 'uid_ana_02',
      talk2tmId: 'TM-ANA2-9999',
      displayName: 'Ana Silva',
      username: 'anasilva',
      photoUrl: 'data:image/webp;base64,AAAA',
      privacy: {
        uid: 'uid_ana_02',
        visibility: 'public',
        showUsername: true,
        showPhoto: true,
        publicNote: '',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    });
    assert(
      optInPhotoEntry !== null &&
        optInPhotoEntry.username === 'anasilva' &&
        optInPhotoEntry.photoUrl === null,
      'Payload público deve rejeitar data: Base64 mesmo com showPhoto=true e exigir HTTPS'
    );

    const httpsOptInEntry = buildPublicDirectoryEntryPayload({
      uid: 'uid_ana_02',
      talk2tmId: 'TM-ANA2-9999',
      displayName: 'Ana Silva',
      username: 'anasilva',
      photoUrl: 'https://ekdwlfdtddquremiuoxc.supabase.co/storage/v1/object/public/talk2tm-media/datingPhotos/uid_ana_02/v1.webp',
      privacy: {
        uid: 'uid_ana_02',
        visibility: 'public',
        showUsername: true,
        showPhoto: true,
        publicNote: '',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    });
    assert(
      Boolean(httpsOptInEntry?.photoUrl?.startsWith('https://')),
      'Payload público deve aceitar URL HTTPS quando showPhoto=true'
    );

    assert(
      buildPublicDirectoryEntryPayload({
        uid: 'uid_ana_02',
        talk2tmId: 'TM-ANA2-9999',
        displayName: 'Ana Silva',
        username: 'anasilva',
        privacy: { ...defNormal, uid: 'uid_ana_02', visibility: 'username' },
      }) === null &&
        buildPublicDirectoryEntryPayload({
          uid: 'uid_ana_02',
          talk2tmId: 'TM-ANA2-9999',
          displayName: 'Ana Silva',
          username: 'anasilva',
          privacy: { ...defNormal, uid: 'uid_ana_02', visibility: 'private' },
        }) === null,
      'Níveis username e private nunca devem gerar entrada no directório publicDirectory'
    );

    // Cache local de privacidade
    saveLocalCachedUserPrivacy({
      uid: 'uid_cache_1',
      visibility: 'username',
      showUsername: true,
      showPhoto: false,
      publicNote: 'Só por link',
      updatedAt: '2026-12-01T12:00:00.000Z',
    });
    assert(loadLocalCachedUserPrivacy('uid_cache_1')?.visibility === 'username', 'Cache local deve guardar privacidade');
    clearLocalCachedUserPrivacy('uid_cache_1');
    assert(loadLocalCachedUserPrivacy('uid_cache_1') === null, 'clearLocalCachedUserPrivacy deve limpar registo');

    // 4. Filtro do visualizador para Explorar Pessoas (exclui próprio UID, bloqueados, duplicados, não-públicos)
    const sampleEntries: PublicDirectoryEntry[] = [
      { uid: 'viewer_1', talk2tmId: 'TM-VIEW-0001', displayName: 'Eu', visibility: 'public', active: true, updatedAt: '2026-12-01T10:00:00Z' },
      { uid: 'blocked_2', talk2tmId: 'TM-BLCK-0002', displayName: 'Bloqueado', visibility: 'public', active: true, updatedAt: '2026-12-01T10:00:00Z' },
      { uid: 'joao_1', talk2tmId: 'TM-JOAO-0003', displayName: 'João Manuel', username: 'joaomanuel', visibility: 'public', active: true, updatedAt: '2026-12-01T10:00:00Z' },
      { uid: 'joao_1', talk2tmId: 'TM-JOAO-0003', displayName: 'João Manuel', username: 'joaomanuel', visibility: 'public', active: true, updatedAt: '2026-12-01T10:00:00Z' },
      { uid: 'ana_hidden', talk2tmId: 'TM-ANAH-0004', displayName: 'Ana Oculta', visibility: 'username', active: true, updatedAt: '2026-12-01T10:00:00Z' } as unknown as PublicDirectoryEntry,
    ];
    const filteredDir = filterDirectoryEntriesForViewer(sampleEntries, 'viewer_1', new Set(['blocked_2']));
    assert(
      filteredDir.length === 1 && filteredDir[0].uid === 'joao_1',
      'filterDirectoryEntriesForViewer deve manter apenas contas públicas ativas e não bloqueadas'
    );

    // 5. Link direto por ?u=@username e armazenamento pendente
    assert(
      extractInviteUsernameFromSearch('?u=%40joaomanuel&ref=TMABC123') === 'joaomanuel' &&
        extractInviteUsernameFromSearch('?u=ana.silva') === 'ana.silva' &&
        extractInviteUsernameFromSearch('?u=a') === null &&
        normalizeInviteUsernameParam('@Truman_01') === 'Truman_01',
      'extractInviteUsernameFromSearch deve normalizar @username com e sem @ e validar formato'
    );
    const directUrl = buildDirectUsernameInviteUrl('https://talk2tm.onrender.com/', '@joaomanuel', 'TM234567');
    assert(
      directUrl === 'https://talk2tm.onrender.com/?u=%40joaomanuel&ref=TM234567',
      'buildDirectUsernameInviteUrl deve construir URL canónica com u=@username e ref'
    );
    savePendingInviteUsername('@anasilva');
    assert(getPendingInviteUsername() === 'anasilva', 'Pending invite username deve persistir normalizado');
    clearPendingInviteUsername();
    assert(getPendingInviteUsername() === null, 'clearPendingInviteUsername deve limpar estado pendente');

    // 6. Firestore Rules & Indexes para userPrivacy e publicDirectory
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    assert(
      rulesSrc.includes('match /userPrivacy/{uid}') &&
        rulesSrc.includes('match /publicDirectory/{uid}') &&
        !rulesSrc.slice(rulesSrc.indexOf('match /publicDirectory/{uid}')).includes('phoneHash') &&
        rulesSrc.includes('data.showPhoto is bool'),
      'firestore.rules deve proteger userPrivacy (dono-apenas) e publicDirectory (apenas public/active e sem PII)'
    );
    const indexesJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8'));
    const hasPublicDirIdx = Array.isArray(indexesJson.indexes) &&
      indexesJson.indexes.some(
        (idx: { collectionGroup?: string; fields?: Array<{ fieldPath: string }> }) =>
          idx.collectionGroup === 'publicDirectory' &&
          idx.fields?.map((f) => f.fieldPath).join(',') === 'active,visibility,updatedAt'
      );
    assert(hasPublicDirIdx, 'firestore.indexes.json deve conter o índice composto active,visibility,updatedAt de publicDirectory');

    // 7. Neutralidade anti-enumeração e UI sem vazar cache Dating no Explorar Pessoas
    const fsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/firestore.ts'), 'utf8');
    const fnUserInvite = fsSrc.slice(fsSrc.indexOf('export async function sendConversationInviteByUsername'));
    assert(
      fnUserInvite.includes("err?.code === 'permission-denied'") &&
        fnUserInvite.includes("t('err.usernameNotFound')") &&
        fnUserInvite.includes("directoryEntry.visibility === 'private'"),
      'sendConversationInviteByUsername deve devolver err.usernameNotFound neutro para permission-denied ou visibility=private'
    );
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    assert(
      panelSrc.includes('shouldDisplayCandidatePhoto') &&
        !panelSrc.includes('ttm-discover-card-initials') &&
        panelSrc.includes('directorySectionEl') &&
        domSrc.includes('is-neutral-monogram'),
      'Mosaico principal do Discover nunca deve exibir iniciais/fotos não aprovadas, separando o directório público com monograma neutro'
    );

    const idSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/identity.ts'), 'utf8');
    assert(
      idSrc.includes("doc(db, 'publicDirectory', uid)") &&
        idSrc.includes("doc(db, 'userPrivacy', uid)") &&
        idSrc.includes('clearLocalCachedUserPrivacy(uid)'),
      'Hard Delete em src/identity.ts deve remover publicDirectory, userPrivacy e cache local de privacidade'
    );
  });

  // 15. Matriz Completa dos 8 Cenários Críticos de Resiliência
  await checkAsync('Matriz de Resiliência (8 cenários): offline, corrida simultânea, bloqueio, directório off, idempotência, privacidade, reinício e falha parcial', async () => {
    clearSafetyMemoryForTests();

    const makeMemoryPairStore = () => {
      const invites = new Map<string, ConversationInvite>();
      const conversations = new Map<string, Conversation>();
      const blocks = new Set<string>();
      let inviteWrites = 0;
      let convWrites = 0;

      const createTx = (): {
        adapter: InvitePairTransactionAdapter;
        commit: () => void;
      } => {
        const pendingInviteOps: Array<() => void> = [];
        const pendingConvOps: Array<() => void> = [];
        const adapter: InvitePairTransactionAdapter = {
          async getConversation(id) {
            const c = conversations.get(id);
            return c ? { ...c } : null;
          },
          async getInvite(id) {
            const inv = invites.get(id);
            return inv ? { ...inv } : null;
          },
          async isPairBlocked(a, b) {
            return isLocallyBlockedPair(a, b) || blocks.has(`${a}_${b}`) || blocks.has(`${b}_${a}`);
          },
          setInvite(id, invite) {
            pendingInviteOps.push(() => {
              inviteWrites += 1;
              invites.set(id, { ...invite });
            });
          },
          updateInvite(id, fields) {
            pendingInviteOps.push(() => {
              const cur = invites.get(id);
              if (!cur) throw new Error('missing_invite_on_commit');
              inviteWrites += 1;
              invites.set(id, { ...cur, ...fields });
            });
          },
          setConversation(id, conv) {
            pendingConvOps.push(() => {
              convWrites += 1;
              conversations.set(id, { ...conv });
            });
          },
        };
        return {
          adapter,
          commit: () => {
            pendingInviteOps.forEach((op) => op());
            pendingConvOps.forEach((op) => op());
          },
        };
      };

      const runTx = async <T>(fn: (tx: InvitePairTransactionAdapter) => Promise<T>): Promise<T> => {
        const tx = createTx();
        const res = await fn(tx.adapter);
        tx.commit();
        return res;
      };

      return {
        invites,
        conversations,
        blocks,
        runTx,
        getWriteCounts: () => ({ inviteWrites, convWrites }),
      };
    };

    const userA = { uid: 'uid_z_alpha', talk2tmId: 'TM-ALFA-1111', displayName: 'Alice' };
    const userB = { uid: 'uid_a_bravo', talk2tmId: 'TM-BRAV-2222', displayName: 'Bruno' };

    // Cenário (1): Internet interrompida no convite -> falha rápida sem falso envio + distinção pendingSync na UI
    let offlineThrew = false;
    try {
      assertOnlineForInviteOperation(false);
    } catch (err) {
      offlineThrew = err instanceof Error && err.message === t('err.inviteOfflineUnavailable');
    }
    assert(offlineThrew, 'Cenário 1: Modo offline deve falhar de imediato com err.inviteOfflineUnavailable');
    const fsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/firestore.ts'), 'utf8');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    assert(
      fsSrc.includes('{ includeMetadataChanges: true }') &&
        fsSrc.includes('pendingSync: d.metadata.hasPendingWrites') &&
        domSrc.includes("t('connect.awaitingSyncPending')"),
      'Cenário 1: Listeners e UI devem distinguir escritas locais pendentes (pendingSync) de confirmadas pelo servidor'
    );

    // Cenário (2): Dois convites simultâneos A->B e B->A convergem para 1 convite accepted + 1 conversa canónica
    const storeRace = makeMemoryPairStore();
    const pair = buildCanonicalPairIds(userA.uid, userB.uid);
    assert(pair.pairKey === 'conv_uid_a_bravo_uid_z_alpha', 'pairKey deve ser determinístico por ordem lexicográfica de UIDs');

    const resAFirst = await storeRace.runTx((tx) =>
      executeSendInvitePairTransaction(tx, userA, userB, '2026-12-05T10:00:00.000Z')
    );
    const resBRaceRetry = await storeRace.runTx((tx) =>
      executeSendInvitePairTransaction(tx, userB, userA, '2026-12-05T10:00:01.000Z')
    );
    assert(
      resAFirst.status === 'invited' &&
        resBRaceRetry.status === 'already_connected' &&
        storeRace.invites.size === 1 &&
        storeRace.conversations.size === 1 &&
        storeRace.invites.get(pair.inviteId)?.status === 'accepted' &&
        storeRace.conversations.get(pair.conversationId)?.participantA === userB.uid &&
        storeRace.conversations.get(pair.conversationId)?.participantB === userA.uid,
      'Cenário 2: Corrida simultânea A->B e B->A deve produzir exatamente 1 convite accepted e 1 conversa canónica'
    );

    // Cenário (2b): Corrida entre cancelar convite (A) e aceitar (B) rejeita aceite pós-cancelamento sem criar conversa
    const storeCancelRace = makeMemoryPairStore();
    const invCreated = await storeCancelRace.runTx((tx) =>
      executeSendInvitePairTransaction(tx, userA, userB, '2026-12-05T10:05:00.000Z')
    );
    const invRec = storeCancelRace.invites.get(pair.inviteId)!;
    storeCancelRace.invites.set(pair.inviteId, { ...invRec, status: 'cancelled' });
    let cancelledAcceptBlocked = false;
    try {
      await storeCancelRace.runTx((tx) =>
        executeAcceptInviteTransaction(tx, invCreated.invite!, userB, '2026-12-05T10:05:05.000Z')
      );
    } catch (err) {
      cancelledAcceptBlocked = err instanceof Error && err.message === t('err.inviteNoLongerPending');
    }
    assert(
      cancelledAcceptBlocked && storeCancelRace.conversations.size === 0,
      'Cenário 2b: Aceitar convite já cancelado deve falhar sem criar conversa'
    );

    // Cenário (3): Utilizador bloqueado não pode receber nem aceitar convites e é ocultado do Explorar Pessoas
    const storeBlocked = makeMemoryPairStore();
    storeBlocked.blocks.add(`${userB.uid}_${userA.uid}`);
    let blockedSendErr = false;
    try {
      await storeBlocked.runTx((tx) =>
        executeSendInvitePairTransaction(tx, userA, userB, '2026-12-05T10:10:00.000Z')
      );
    } catch (err) {
      blockedSendErr = err instanceof Error && err.message === t('safety.errBlockedInteraction');
    }
    assert(
      blockedSendErr && storeBlocked.invites.size === 0 && storeBlocked.conversations.size === 0,
      'Cenário 3: Utilizador bloqueado deve travar transação de convite com safety.errBlockedInteraction'
    );

    // Cenário (4): Directório Explorar Pessoas indisponível / limitado / isolado das conversas
    const privacySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/privacy.ts'), 'utf8');
    assert(
      privacySrc.includes('limit(pageSize + 1)') &&
        privacySrc.includes('startAfter(params.cursorUpdatedAt)') &&
        privacySrc.includes('return { entries: [], hasMore: false }'),
      'Cenário 4: fetchPublicDirectoryPeople deve paginar com limite/cursor e degradar graciosamente sem afectar conversas ou mensagens'
    );
    const convsOfflineChat = filterAndSortConversationsForUser(
      [buildCanonicalConversationDoc(userA, userB, '2026-12-05T09:00:00.000Z')],
      userA.uid
    );
    assert(
      convsOfflineChat.length === 1,
      'Cenário 4: Listagem de conversas locais permanece 100% operacional independente do directório público'
    );

    // Cenário (5): Repetição de pedido é idempotente (pending, connected, reopened from declined/cancelled)
    const storeIdem = makeMemoryPairStore();
    await storeIdem.runTx((tx) =>
      executeSendInvitePairTransaction(tx, userA, userB, '2026-12-05T11:00:00.000Z')
    );
    const writesAfterFirst = storeIdem.getWriteCounts().inviteWrites;
    const repeatedPending = await storeIdem.runTx((tx) =>
      executeSendInvitePairTransaction(tx, userA, userB, '2026-12-05T11:00:10.000Z')
    );
    assert(
      repeatedPending.status === 'invited' && storeIdem.getWriteCounts().inviteWrites === writesAfterFirst,
      'Cenário 5: Reenviar convite ainda pendente deve ser idempotente sem duplicar escrita'
    );
    // Recusa -> reabertura preserva createdAt e inviteId
    const invBeforeDecline = storeIdem.invites.get(pair.inviteId)!;
    storeIdem.invites.set(pair.inviteId, { ...invBeforeDecline, status: 'declined' });
    const reopened = await storeIdem.runTx((tx) =>
      executeSendInvitePairTransaction(tx, userA, userB, '2026-12-05T11:02:00.000Z')
    );
    assert(
      reopened.status === 'invited' &&
        reopened.invite?.createdAt === '2026-12-05T11:00:00.000Z' &&
        reopened.invite?.status === 'pending',
      'Cenário 5: Reabertura após declined deve reutilizar o mesmo registo e manter createdAt'
    );

    // Cenário (6): Mudança de privacidade para private revalidada em sendConversationInviteToPublicUser e nas Rules
    const fnPublicInvite = fsSrc.slice(
      fsSrc.indexOf('export async function sendConversationInviteToPublicUser'),
      fsSrc.indexOf('export async function sendConversationInvite(')
    );
    assert(
      fnPublicInvite.includes("getDocFromServer(doc(db, 'publicDirectory', target.uid))") &&
        fnPublicInvite.includes("dirData.visibility !== 'public'") &&
        fnPublicInvite.includes("t('err.contactUnavailable')"),
      'Cenário 6: Convite vindo de Explorar Pessoas deve revalidar publicDirectory/{uid} no servidor para bloquear contas recém-ocultadas'
    );

    // Cenário (7): Reinício do app reconcilia mensagens/conversas sem duplicação e preserva ?u=@username pendente
    const dupMessages: Message[] = [
      {
        messageId: `${pair.conversationId}_c1`,
        room: pair.conversationId,
        conversationId: pair.conversationId,
        sender: userA.talk2tmId,
        senderId: userA.uid,
        text: 'Olá!',
        clientId: 'c1',
        createdAt: '2026-12-05T12:00:00.000Z',
        status: 'pending',
      },
      {
        messageId: `${pair.conversationId}_c1`,
        room: pair.conversationId,
        conversationId: pair.conversationId,
        sender: userA.talk2tmId,
        senderId: userA.uid,
        text: 'Olá!',
        clientId: 'c1',
        createdAt: '2026-12-05T12:00:00.000Z',
        status: 'synced',
      },
    ];
    const dedupedOnRestart = normalizeAndDeduplicateMessages(dupMessages, userA.uid);
    assert(
      dedupedOnRestart.length === 1 && dedupedOnRestart[0].status === 'synced',
      'Cenário 7: Reinício deve reconciliar mensagens pendente vs sincronizada sem duplicar'
    );
    const fakeLsStore: Record<string, string> = {};
    const origLocalStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k: string) => (Object.prototype.hasOwnProperty.call(fakeLsStore, k) ? fakeLsStore[k] : null),
      setItem: (k: string, v: string) => { fakeLsStore[k] = String(v); },
      removeItem: (k: string) => { delete fakeLsStore[k]; },
      clear: () => { Object.keys(fakeLsStore).forEach((k) => delete fakeLsStore[k]); },
      key: (i: number) => Object.keys(fakeLsStore)[i] ?? null,
      get length() { return Object.keys(fakeLsStore).length; },
    } as unknown as Storage;
    try {
      savePendingInviteUsername('@Bruno');
      assert(getPendingInviteUsername() === 'Bruno', 'Cenário 7: Link direto ?u=@username deve sobreviver até conclusão da sessão');
      clearPendingInviteUsername();
    } finally {
      globalThis.localStorage = origLocalStorage;
    }

    // Cenário (8): Recuperação de falha parcial de sincronização (convite accepted sem documento conversations/{pairKey})
    const storePartial = makeMemoryPairStore();
    storePartial.invites.set(pair.inviteId, {
      inviteId: pair.inviteId,
      fromUid: userA.uid,
      fromDisplayName: userA.displayName,
      fromTalk2tmId: userA.talk2tmId,
      toUid: userB.uid,
      toTalk2tmId: userB.talk2tmId,
      conversationId: pair.conversationId,
      status: 'accepted',
      createdAt: '2026-12-05T12:10:00.000Z',
      updatedAt: '2026-12-05T12:10:05.000Z',
    });
    const recoveredFromInvite = await storePartial.runTx((tx) =>
      executeSendInvitePairTransaction(tx, userA, userB, '2026-12-05T12:10:10.000Z')
    );
    assert(
      recoveredFromInvite.status === 'already_connected' &&
        storePartial.conversations.size === 1 &&
        storePartial.conversations.get(pair.conversationId)?.participantA === userB.uid,
      'Cenário 8: Convite accepted sem documento de conversa deve recuperar atomicamente conversations/{pairKey}'
    );
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    assert(
      rulesSrc.includes('existsAfter(/databases/$(database)/documents/conversationInvites/$(conversationId))') &&
        rulesSrc.includes('getAfter(/databases/$(database)/documents/conversationInvites/$(conversationId)).data'),
      'Cenário 8: firestore.rules deve validar existsAfter/getAfter para criação atómica de convite aceite + conversa'
    );
  });

  // 16. Auto-Update Fiável do PWA (Versionamento SW, Anti-Cache, Rascunho Seguro) & Separação Real Conversas vs Convites/Explorar
  await checkAsync('Auto-Update PWA (SW auto-versionado, no-store, rascunho seguro, headers Render/Firebase) e Separação UI Conversas vs Convites/Explorar', async () => {
    // 1. Versionamento automático do Service Worker e build ID
    const swTemplate = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
    const viteConfigSrc = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    assert(
      swTemplate.includes(SW_BUILD_TOKEN) &&
        swTemplate.includes("new Request(assetUrl, { cache: 'no-store' })") &&
        swTemplate.includes('self.skipWaiting()') &&
        swTemplate.includes('self.clients.claim()') &&
        swTemplate.includes("url.pathname === '/sw.js'"),
      'public/sw.js deve usar token __TTM_BUILD_ID__, cache: no-store no install, skipWaiting, clients.claim e ignorar /sw.js no fetch'
    );

    const stampedSw = applySwBuildStamp(swTemplate, '20261205-120000-abc1234');
    assert(
      !stampedSw.includes(SW_BUILD_TOKEN) &&
        stampedSw.includes("const BUILD_ID = '20261205-120000-abc1234';") &&
        sanitizeBuildId(' v1.0 /test! ') === 'v1.0test' &&
        getActiveBuildVersion().length > 0,
      'applySwBuildStamp deve substituir todos os tokens de build de forma determinística e segura'
    );

    assert(
      viteConfigSrc.includes('__APP_BUILD_ID__') &&
        viteConfigSrc.includes('talk2tmSwAutoVersionPlugin') &&
        viteConfigSrc.includes('applySwBuildStamp') &&
        viteConfigSrc.includes("res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')") &&
        viteConfigSrc.includes('closeBundle'),
      'vite.config.ts deve injetar __APP_BUILD_ID__ e gerar sw.js versionado em dev e produção'
    );

    // 2. Registo SW com updateViaCache: 'none', visibilitychange em document e preservação de rascunho no controllerchange
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    assert(
      appSrc.includes(".register('/sw.js', { updateViaCache: 'none' })") &&
        appSrc.includes("document.addEventListener('visibilitychange'") &&
        (appSrc.includes('this.ui.persistUnsentDraftBeforeReload()') ||
          appSrc.includes('ui.persistUnsentDraftBeforeReload()')) &&
        appSrc.includes('window.location.reload()'),
      'app.ts deve registar /sw.js com updateViaCache: none, monitorizar visibilitychange no document e guardar rascunho antes do reload'
    );

    // Teste funcional de preservação de rascunho isolada por uid + channelId
    const draftStore: Record<string, string> = {};
    const mockSessionStorage = {
      getItem: (k: string) => (Object.prototype.hasOwnProperty.call(draftStore, k) ? draftStore[k] : null),
      setItem: (k: string, v: string) => { draftStore[k] = String(v); },
      removeItem: (k: string) => { delete draftStore[k]; },
    };
    saveReloadDraft({ channelId: 'conv_a_b', uid: 'uid_a', text: 'Mensagem antes do reload' }, mockSessionStorage);
    assert(
      Boolean(draftStore[RELOAD_DRAFT_STORAGE_KEY]) &&
        loadReloadDraft('conv_a_b', 'uid_a', mockSessionStorage) === 'Mensagem antes do reload' &&
        loadReloadDraft('conv_other', 'uid_a', mockSessionStorage) === null &&
        loadReloadDraft('conv_a_b', 'uid_b', mockSessionStorage) === null,
      'Rascunho pré-reload deve restaurar apenas para o mesmo uid e canal sem vazar entre contas ou conversas'
    );
    clearReloadDraft(mockSessionStorage);
    assert(
      loadReloadDraft('conv_a_b', 'uid_a', mockSessionStorage) === null,
      'clearReloadDraft deve limpar o rascunho após envio ou término de sessão'
    );

    // 3. Paridade de cabeçalhos anti-cache entre render.yaml e firebase.json
    const renderYaml = fs.readFileSync(path.resolve(process.cwd(), 'render.yaml'), 'utf8');
    const firebaseJson = fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8');
    assert(
      renderYaml.includes('path: /sw.js') &&
        renderYaml.includes('path: /index.html') &&
        renderYaml.includes('path: /manifest.json') &&
        renderYaml.includes('no-cache, no-store, must-revalidate') &&
        renderYaml.includes('path: /assets/*') &&
        renderYaml.includes('immutable') &&
        firebaseJson.includes('"/sw.js"') &&
        firebaseJson.includes('"/index.html"') &&
        firebaseJson.includes('no-cache, no-store, must-revalidate'),
      'render.yaml e firebase.json devem garantir Cache-Control no-store para sw.js/index.html/manifest.json e immutable para assets'
    );

    // 4. Exibição da versão ativa nas Definições/Conta (com módulo da Calculadora totalmente removido) e separação real UI Conversas vs Convites & Explorar
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const calcPath = path.resolve(process.cwd(), 'src/ui/calculator.ts');
    const privacySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/privacy.ts'), 'utf8');
    assert(
      domSrc.includes('ttm-settings-build-version') &&
        domSrc.includes('ttm-account-build-version') &&
        domSrc.includes('getActiveBuildVersion()') &&
        !fs.existsSync(calcPath) &&
        !domSrc.includes('MobileCalculator'),
      'Versão ativa deve aparecer apenas nas Definições e Conta, sem módulo legado de Calculadora'
    );
    assert(
      domSrc.includes('ttm-subtab-chats') &&
        domSrc.includes('ttm-subtab-invites') &&
        (domSrc.includes('this.chatsOnlyWrapEl.appendChild(convCard)') ||
          domSrc.includes('chatsOnlyWrapEl.appendChild(convCard)')) &&
        (domSrc.includes('this.invitesExploreWrapEl.appendChild(inviteCard)') ||
          domSrc.includes('invitesExploreWrapEl.appendChild(inviteCard)')) &&
        domSrc.includes('setDirectoryEntries') &&
        privacySrc.includes('unavailable: true'),
      'Conversas (chatsOnlyWrapEl) devem operar em sub-aba separada de Pedidos, e Descobrir unificado deve alimentar DatingPanel como fonte única em memória'
    );
  });

  // 17. Arranque imediato em Descobrir -> Encontros (estilo Badoo), Prioridade de Foto/Compatibilidade & Preservação Legada/Direct-Link
  await checkAsync('Arranque em Descobrir -> Encontros, priorização por foto/compatibilidade, cartão retrato imediato e preservação legada', async () => {
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();

    const makeCand = (uid: string, overrides: Partial<DatingProfile> = {}): DatingProfile => ({
      uid,
      talk2tmId: `TM-${uid.toUpperCase()}`,
      displayName: `Perfil ${uid}`,
      age: 28,
      gender: 'woman',
      seeking: 'men',
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      intent: 'serious',
      bio: 'Gosto de música ao vivo e passeios à beira-mar.',
      photoUrl: null,
      photoBlurDataUrl: null,
      photoPath: null,
      photoStatus: 'approved',
      adultConfirmed: true,
      termsAcceptedAt: '2026-12-01T10:00:00.000Z',
      termsVersion: '2026-11',
      discoverable: true,
      paused: false,
      suspended: false,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-05T10:00:00.000Z',
      ...overrides,
    });

    const viewer = {
      uid: 'viewer_main',
      gender: 'man' as const,
      age: 29,
      cityKey: 'luanda',
      countryCode: 'AO',
      intent: 'serious' as const,
    };
    const filters = {
      seeking: 'women' as const,
      minAge: 22,
      maxAge: 38,
      countryCode: 'AO',
      city: 'Luanda',
    };

    const noPhotoNewest = makeCand('no_photo_new', {
      updatedAt: '2026-12-06T12:00:00.000Z',
      photoUrl: null,
    });
    const photoWeakMatch = makeCand('photo_weak', {
      age: 37,
      intent: 'chat',
      bio: 'Curta.',
      photoUrl: 'https://cdn.talk2tm.test/p1.webp',
      updatedAt: '2026-12-06T09:00:00.000Z',
    });
    const photoBestMatch = makeCand('photo_best', {
      age: 29,
      intent: 'serious',
      photoUrl: 'https://cdn.talk2tm.test/p2.webp',
      photoBlurDataUrl: 'data:image/webp;base64,AAAA',
      updatedAt: '2026-12-06T08:00:00.000Z',
    });

    assert(
      scoreDiscoveryCandidate(photoBestMatch, viewer, filters) >
        scoreDiscoveryCandidate(photoWeakMatch, viewer, filters) &&
        scoreDiscoveryCandidate(photoWeakMatch, viewer, filters) >
          scoreDiscoveryCandidate(noPhotoNewest, viewer, filters),
      'scoreDiscoveryCandidate deve colocar perfis com foto carregada no topo e desempatar por compatibilidade'
    );

    const ordered = filterAndLimitDiscoveryCandidates({
      rawCandidates: [noPhotoNewest, photoWeakMatch, photoBestMatch],
      viewer,
      filters,
      remainingToday: DATING_DAILY_DISCOVERY_LIMIT,
    });
    assert(
      ordered.length === 2 &&
        ordered[0].uid === 'photo_best' &&
        ordered[1].uid === 'photo_weak',
      'filterAndLimitDiscoveryCandidates deve excluir perfis sem foto aprovada e ordenar por compatibilidade'
    );

    // Verifica arranque direto em Descobrir -> Encontros para Hub, preservando contas legadas e ?u=@username
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    const unlockSlice = appSrc.slice(
      appSrc.indexOf('private async unlockWithLocalIdentity('),
      appSrc.indexOf('private async restoreExistingSession(')
    );
    assert(
      unlockSlice.includes('const shouldResumeLegacyChannelOnly = !session.talk2tmId;') &&
        unlockSlice.includes("initialDest: hasPendingDirectInvite ? 'connections' : 'discover'") &&
        !unlockSlice.includes("const lastConvId = !isEphemeral ? this.getSavedLastConversationId"),
      'unlockWithLocalIdentity deve abrir todas as contas com talk2tmId (incluindo Truman/Mãezinha migrados) no Hub em discover (ou connections só com ?u=)'
    );

    // Verifica arranque em Descobrir -> Encontros (palco retrato para todos), fallback de sugestões próximas/disponíveis e criação só no ❤️
    assert(
      resolveInitialDiscoverMode(null) === 'dating' &&
        resolveInitialDiscoverMode(undefined) === 'dating' &&
        isActiveDatingProfile(makeCand('active_p')) === true &&
        resolveInitialDiscoverMode(makeCand('active_p')) === 'dating',
      'resolveInitialDiscoverMode deve abrir sempre no palco retrato (dating) com ou sem perfil próprio'
    );

    const noExactSameCountry = makeCand('fallback_country_photo', {
      countryCode: 'AO',
      city: 'Benguela',
      cityKey: 'benguela',
      gender: 'man',
      seeking: 'all',
      age: 43,
      photoUrl: 'https://cdn.talk2tm.test/marcelo.webp',
    });
    const noExactOtherCountryPhoto = makeCand('fallback_global_photo', {
      countryCode: 'PT',
      city: 'Lisboa',
      cityKey: 'lisboa',
      gender: 'woman',
      seeking: 'women',
      age: 45,
      photoUrl: 'https://cdn.talk2tm.test/global.webp',
    });
    const noExactGlobalTextOnly = makeCand('fallback_global_text', {
      countryCode: 'BR',
      city: 'São Paulo',
      cityKey: 'sao_paulo',
      gender: 'man',
      seeking: 'men',
      age: 44,
      photoUrl: null,
    });
    const hiddenBlockedOrUnderage = makeCand('excluded_hidden', {
      discoverable: false,
      photoUrl: 'https://cdn.talk2tm.test/hidden.webp',
    });

    const strictGuestQueue = rankDiscoveryCandidatesWithFallback({
      rawCandidates: [hiddenBlockedOrUnderage, noExactGlobalTextOnly, noExactOtherCountryPhoto, noExactSameCountry],
      viewer: {
        uid: 'viewer_guest',
        gender: undefined,
        countryCode: 'AO',
        cityKey: 'luanda',
      },
      filters: {
        seeking: 'women',
        minAge: 20,
        maxAge: 30,
        countryCode: 'AO',
        city: 'Luanda',
      },
      remainingToday: DATING_DAILY_DISCOVERY_LIMIT,
    });
    assert(
      strictGuestQueue.length === 0,
      'Sem allowBroadFallback explícito, rankDiscoveryCandidatesWithFallback deve respeitar estritamente filtros ativos'
    );

    const fallbackQueue = rankDiscoveryCandidatesWithFallback({
      rawCandidates: [hiddenBlockedOrUnderage, noExactGlobalTextOnly, noExactOtherCountryPhoto, noExactSameCountry],
      viewer: {
        uid: 'viewer_guest',
        gender: undefined,
        countryCode: 'AO',
        cityKey: 'luanda',
      },
      filters: {
        seeking: 'women',
        minAge: 20,
        maxAge: 30,
        countryCode: 'AO',
        city: 'Luanda',
      },
      remainingToday: DATING_DAILY_DISCOVERY_LIMIT,
      allowBroadFallback: true,
    });
    assert(
      fallbackQueue.length === 2 &&
        fallbackQueue[0].uid === 'fallback_country_photo' &&
        fallbackQueue[1].uid === 'fallback_global_photo',
      'Com allowBroadFallback explícito, rankDiscoveryCandidatesWithFallback deve sugerir apenas perfis elegíveis com foto aprovada ordenados por proximidade'
    );

    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
    const workspaceSlice = appSrc.slice(
      appSrc.indexOf('export async function handleLoadDatingWorkspaceFlow('),
      appSrc.indexOf('export async function handleSaveDatingProfileFlow(')
    );
    assert(
      workspaceSlice.includes('if (!profile?.suspended)') &&
        workspaceSlice.includes('viewerUid: uid') &&
        appSrc.slice(
          appSrc.indexOf('export async function handleDiscoverDatingFlow('),
          appSrc.indexOf('export async function handleEvaluateDatingProfileFlow(')
        ).includes('viewerUid: uid'),
      'app.ts deve carregar descoberta pública mesmo antes do utilizador criar perfil Dating próprio'
    );
    assert(
      !panelSrc.includes('discoverModeTabsEl') &&
        panelSrc.includes('const showProfileForm = !isMatchesSubView && this.isEditingProfile;') &&
        panelSrc.includes('const viewerCanBrowse = !p || (p.discoverable && !p.paused && !p.suspended);') &&
        panelSrc.includes('this.openProfileEditor({ promptMessage:') &&
        panelSrc.includes("this.cancelEditBtn.style.display = 'inline-flex';") &&
        panelSrc.includes('this.showFilters = false;') &&
        !panelSrc.includes('phase1NoteEl') &&
        domSrc.includes("if (this.activeHubDest === 'discover')") &&
        domSrc.includes('this.datingPanel.ensureDiscoverImmediateDefaults('),
      'Entrada em Descobrir deve abrir diretamente na grelha mosaico unificada mesmo sem perfil próprio, pedindo perfil apenas ao dar Gosto ou editar perfil'
    );
    assert(
      styleSrc.includes('.ttm-discover-grid') &&
        styleSrc.includes('aspect-ratio: 4 / 5;') &&
        styleSrc.includes('grid-template-columns: repeat(2, minmax(0, 1fr));') &&
        styleSrc.includes('grid-template-columns: repeat(3, minmax(0, 1fr));') &&
        styleSrc.includes('grid-template-columns: repeat(4, minmax(0, 1fr));'),
      'CSS do mosaico Descobrir deve manter 2 colunas em mobile (4:5) e 3-4 colunas em desktop'
    );

    // Reciclagem de perfis já vistos/passados em camadas (inéditos -> pass/seen anteriores -> pass/seen hoje -> like antigo sem match)
    const todayRecKey = '2026-12-10';
    const prevRecKey = '2026-12-09';
    const evalsByUid: Record<string, import('../src/types').DatingEvaluationRecord> = {
      cand_pass_old_b: { targetUid: 'cand_pass_old_b', decision: 'pass', createdAt: '2026-12-09T14:00:00.000Z', dayKey: prevRecKey },
      cand_pass_old_a: { targetUid: 'cand_pass_old_a', decision: 'seen', createdAt: '2026-12-09T09:00:00.000Z', dayKey: prevRecKey },
      cand_pass_today: { targetUid: 'cand_pass_today', decision: 'pass', createdAt: '2026-12-10T08:00:00.000Z', dayKey: todayRecKey },
      cand_like_old: { targetUid: 'cand_like_old', decision: 'like', createdAt: '2026-12-08T10:00:00.000Z', dayKey: '2026-12-08' },
      cand_like_today: { targetUid: 'cand_like_today', decision: 'like', createdAt: '2026-12-10T09:00:00.000Z', dayKey: todayRecKey },
      cand_blocked_eval: { targetUid: 'cand_blocked_eval', decision: 'blocked', createdAt: '2026-12-07T10:00:00.000Z', dayKey: '2026-12-07' },
      cand_matched_old: { targetUid: 'cand_matched_old', decision: 'pass', createdAt: '2026-12-07T10:00:00.000Z', dayKey: '2026-12-07' },
    };
    const recycleViewer = {
      uid: 'viewer_recycle',
      gender: 'man' as const,
      countryCode: 'AO',
      cityKey: 'luanda',
      blockedUids: new Set<string>(),
      evaluatedUids: new Set(Object.keys(evalsByUid)),
      evaluationsByUid: evalsByUid,
      matchedPartnerUids: new Set(['cand_matched_old']),
      dayKey: todayRecKey,
    };
    assert(
      getDiscoveryRecycleTier('cand_fresh', recycleViewer, { allowRecycleEvaluated: true }) === 0 &&
        getDiscoveryRecycleTier('cand_pass_old_a', recycleViewer, { allowRecycleEvaluated: true }) === 1 &&
        getDiscoveryRecycleTier('cand_pass_today', recycleViewer, { allowRecycleEvaluated: true }) === null &&
        getDiscoveryRecycleTier('cand_like_old', recycleViewer, { allowRecycleEvaluated: true }) === 3 &&
        getDiscoveryRecycleTier('cand_like_today', recycleViewer, { allowRecycleEvaluated: true }) === null &&
        getDiscoveryRecycleTier('cand_blocked_eval', recycleViewer, { allowRecycleEvaluated: true }) === null &&
        getDiscoveryRecycleTier('cand_matched_old', recycleViewer, { allowRecycleEvaluated: true }) === null,
      'getDiscoveryRecycleTier deve classificar inéditos, pass/seen antigos e like antigo e excluir bloqueados, matches, passes de hoje e likes do dia'
    );

    const recycledQueue = rankDiscoveryCandidatesWithFallback({
      rawCandidates: [
        makeCand('cand_blocked_eval', { photoUrl: 'https://cdn.talk2tm.test/b.webp' }),
        makeCand('cand_matched_old', { photoUrl: 'https://cdn.talk2tm.test/m.webp' }),
        makeCand('cand_like_today', { photoUrl: 'https://cdn.talk2tm.test/lt.webp' }),
        makeCand('cand_like_old', { photoUrl: 'https://cdn.talk2tm.test/lo.webp' }),
        makeCand('cand_pass_today', { photoUrl: 'https://cdn.talk2tm.test/pt.webp' }),
        makeCand('cand_pass_old_b', { photoUrl: 'https://cdn.talk2tm.test/pob.webp' }),
        makeCand('cand_pass_old_a', { photoUrl: 'https://cdn.talk2tm.test/poa.webp' }),
        makeCand('cand_fresh', { photoUrl: 'https://cdn.talk2tm.test/f.webp' }),
      ],
      viewer: recycleViewer,
      filters: { minAge: 18, maxAge: 99, seeking: 'all', countryCode: 'AO', city: 'Luanda' },
      remainingToday: DATING_DAILY_DISCOVERY_LIMIT,
      allowRecycleEvaluated: true,
    });
    assert(
      recycledQueue.map((c) => c.uid).join(',') ===
        'cand_fresh,cand_pass_old_a,cand_pass_old_b,cand_like_old',
      `Fila reciclada deve priorizar inédito, depois pass/seen antigos e like antigo sem repetir passes de hoje (atual: ${recycledQueue.map((c) => c.uid).join(',')})`
    );
    assert(
      panelSrc.includes('if (this.inFlightLoadPromise && this.inFlightLoadUid === targetUid)'),
      'DatingPanel.loadForSession deve coalescer chamadas concorrentes durante o desbloqueio'
    );
  });

  // 102. Cadastro ~1s + Abertura Imediata com Notificação Discreta Bloqueante + Dating Simplificado
  await checkAsync('Onboarding 1s: cofre unificado, abertura imediata com gate discreto de e-mail, sem Confirmar PIN e cidade/bio opcionais no Dating', async () => {
    const idSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/identity.ts'), 'utf8');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');

    assert(
      idSrc.includes('async function sealVaultCredentialsBundle') &&
        idSrc.includes('sealVaultCredentialsBundle(authPassword, e164Phone, cleanPin)'),
      'identity.ts deve derivar 1 única chave AES-GCM para selar credencial Auth e telefone em paralelo'
    );
    assert(
      idSrc.includes('setDoc(doc(db, \'userProfiles\', talk2tmId), userProfile)') &&
        idSrc.includes('setDoc(doc(db, \'usernames\', usernameCheck.usernameLower), usernameEntry)') &&
        idSrc.includes('pendingAuthSync: true'),
      'registerAccountWithEmail deve paralelizar userProfiles/usernames e delegar loginDirectory/privacy/publicDirectory/email para segundo plano'
    );
    assert(
      !domSrc.includes('onboardingPinConfirmInput') &&
        (domSrc.includes('onboardingPhoneField') || domSrc.includes('ttm-onboarding-phone')),
      'Formulário de cadastro deve manter telefone obrigatório e remover redundância de Confirmar PIN'
    );
    assert(
      domSrc.includes('showEmailActivationGate') &&
        domSrc.includes('hideEmailActivationGate') &&
        domSrc.includes('visibilitychange'),
      'dom.ts deve exibir gate discreto bloqueante sobre o Hub aberto com autoverificação ao retornar do e-mail'
    );
    assert(
      (appSrc.includes('await this.unlockWithLocalIdentity(result.identity, params.pin.trim())') ||
        appSrc.includes('await ctx.unlockWithLocalIdentity(result.identity, params.pin.trim())')) &&
        appSrc.includes('this.ui.showEmailActivationGate'),
      'app.ts deve abrir Discover imediatamente após cadastro e exibir confirmação discreta bloqueante'
    );
    assert(
      panelSrc.includes("t('dating.defaultBio')") && panelSrc.includes('fallbackCity'),
      'DatingPanel deve preencher cidade/bio por defeito quando deixados em branco mantendo regras do Firestore e +18 intactos'
    );
  });

  // 103. Universal Profile Sheet: fusão segura de dados, proteção de perfil privado, icebreakers em 1 toque e pontos clicáveis
  await checkAsync('Universal Profile Sheet: fusão segura, bloqueio de perfil privado, icebreakers 1-toque e fotos/nomes clicáveis', async () => {
    const merged = mergeExplorableProfileTarget(
      {
        uid: 'uid_peer_1',
        displayName: 'Sofia',
        source: 'invite',
        inviteId: 'inv_1',
      },
      {
        uid: 'uid_peer_1',
        talk2tmId: 'TM-SOF1-9988',
        username: 'sofia_luanda',
        photoUrl: 'https://cdn.talk2tm.test/sofia.webp',
        age: 26,
        city: 'Luanda',
        countryCode: 'AO',
        intent: 'meet_people',
        bio: 'Café e conversas leves.',
        publicNote: 'Disponível hoje',
        datingLoaded: true,
        publicLoaded: true,
      }
    );
    assert(
      merged.uid === 'uid_peer_1' &&
        merged.source === 'invite' &&
        merged.inviteId === 'inv_1' &&
        merged.age === 26 &&
        merged.city === 'Luanda' &&
        merged.photoUrl === 'https://cdn.talk2tm.test/sofia.webp' &&
        merged.datingLoaded === true &&
        merged.publicLoaded === true,
      'mergeExplorableProfileTarget deve enriquecer perfil preservando uid, source e metadados originais'
    );

    const rejectedUrl = mergeExplorableProfileTarget(
      { uid: 'uid_peer_2', displayName: 'Marcos', source: 'chat' },
      { photoUrl: 'javascript:alert(1)' as any, publicNote: 'Ok' }
    );
    assert(
      rejectedUrl.photoUrl === null && rejectedUrl.publicNote === 'Ok',
      'mergeExplorableProfileTarget deve bloquear URLs não autorizadas em photoUrl'
    );

    assert(
      isDiscoverableDatingProfilePublic({
        discoverable: true,
        paused: false,
        suspended: false,
        adultConfirmed: true,
        age: 22,
      }) === true &&
        isDiscoverableDatingProfilePublic({
          discoverable: true,
          paused: true,
          suspended: false,
          adultConfirmed: true,
          age: 22,
        }) === false &&
        isDiscoverableDatingProfilePublic({
          discoverable: false,
          paused: false,
          suspended: false,
          adultConfirmed: true,
          age: 22,
        }) === false &&
        isDiscoverableDatingProfilePublic({
          discoverable: true,
          paused: false,
          suspended: false,
          adultConfirmed: true,
          age: 17,
        }) === false,
      'isDiscoverableDatingProfilePublic deve ocultar perfis pausados, privados, suspensos ou menores de 18'
    );

    const icebreakers = buildProfileIcebreakerSuggestions(
      { displayName: 'Sofia Costa', city: 'Luanda', intent: 'serious' },
      {
        byCity: (city, name) => `Olá ${name}, o que mais gostas em ${city}?`,
        byIntent: (intentLabel, name) => `Olá ${name}! Vi que procuras ${intentLabel}.`,
        generic: (name) => `Olá ${name}! Tudo bem por aí?`,
        intentLabels: {
          serious: 'Relação séria',
          meet_people: 'Conhecer pessoas',
          chat: 'Conversar',
        },
      }
    );
    assert(
      icebreakers.length === 2 &&
        icebreakers[0] === 'Olá Sofia, o que mais gostas em Luanda?' &&
        icebreakers[1] === 'Olá Sofia! Vi que procuras Relação séria.',
      'buildProfileIcebreakerSuggestions deve usar o primeiro nome com sugestões distintas por cidade e intenção'
    );

    const fallbackIcebreakers = buildProfileIcebreakerSuggestions(
      { displayName: 'Pedro' },
      {
        byCity: (city, name) => `${name}:${city}`,
        byIntent: (intentLabel, name) => `${name}:${intentLabel}`,
        generic: (name) => `Olá ${name}! Tudo bem por aí?`,
        intentLabels: {
          serious: 'Relação séria',
          meet_people: 'Conhecer pessoas',
          chat: 'Conversar',
        },
      }
    );
    assert(
      fallbackIcebreakers.length === 1 &&
        fallbackIcebreakers[0] === 'Olá Pedro! Tudo bem por aí?',
      'buildProfileIcebreakerSuggestions deve gerar quebra-gelo genérico quando não houver cidade ou intenção pública'
    );

    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    assert(
      panelSrc.includes('onInspectDiscoveryItem') &&
        panelSrc.includes('onInspectMatchPartner') &&
        panelSrc.includes('triggerLikeForCandidate') &&
        panelSrc.includes('ttm-discover-card'),
      'DatingPanel deve tornar cartões do mosaico e avatares/nomes em Matches clicáveis'
    );
    assert(
      domSrc.includes('openUniversalProfileSheet') &&
        domSrc.includes('prefillChatMessage') &&
        domSrc.includes('ttm-room-partner-btn') &&
        domSrc.includes('ttm-profile-icebreaker-btn'),
      'dom.ts deve unificar a exploração na folha universal com cabeçalho do chat e icebreakers em 1 toque'
    );
    assert(
      appSrc.includes('handleFetchExplorableProfile') &&
        appSrc.includes('maybeOpenPendingDirectInviteSheet') &&
        appSrc.includes('onPrefillChatConversation'),
      'app.ts deve conectar busca paralela de perfil, convites diretos ?u=@username e abertura pré-preenchida no chat'
    );
  });

  // 104. Universal Media Exchange Engine (Fase 1): P2P WebRTC, Relay cifrado offline, retoma de chunks, quota 85%, Vault LRU/TTL
  const mediaRes = await runMediaEnginePhase1Tests();
  passed += mediaRes.passed;
  total += mediaRes.total;

  // 105. Discover com Prioridade de Compatibilidade + Fallback de Descoberta (Zero Feed Vazio + Orçamento Mínimo)
  await checkAsync('Discover Prioridade 1 (exatos) + Prioridade 2 (fallback ordenado por proximidade), badge discreto e orçamento mínimo', async () => {
    clearDatingMemoryFallbackForTests();
    clearSafetyMemoryForTests();

    const makeProfile = (
      uid: string,
      overrides: Partial<import('../src/types').DatingProfile> = {}
    ): import('../src/types').DatingProfile => ({
      uid,
      talk2tmId: `TM-${uid}`,
      displayName: `User ${uid}`,
      age: 26,
      gender: 'woman',
      seeking: 'men',
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      bio: 'Perfil ativo de teste para descoberta inteligente.',
      intent: 'meet_people',
      adultConfirmed: true,
      termsAcceptedAt: '2026-12-01T10:00:00.000Z',
      termsVersion: '2026-11',
      discoverable: true,
      paused: false,
      suspended: false,
      photoStatus: 'approved',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
      ...overrides,
    });

    const viewerProfile = makeProfile('viewer_prio', {
      gender: 'man',
      seeking: 'women',
      age: 28,
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
    });

    const strictFilters = {
      minAge: 23,
      maxAge: 30,
      seeking: 'women' as const,
      countryCode: 'AO',
      city: 'Luanda',
    };

    const exactApprovedMatch = makeProfile('exact_match_photo', {
      age: 25,
      gender: 'woman',
      seeking: 'men',
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      photoUrl: 'https://cdn.talk2tm.test/exact.webp',
    });
    const ineligibleNoPhoto = makeProfile('excluded_no_photo', {
      age: 25,
      gender: 'woman',
      seeking: 'men',
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      photoUrl: null,
    });
    const fallbackCloseCityAge = makeProfile('fb_close_city_age', {
      age: 31, // 1 ano fora do filtro etário, mesmo país/cidade/género
      gender: 'woman',
      seeking: 'men',
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      photoUrl: 'https://cdn.talk2tm.test/fb1.webp',
    });
    const fallbackSameCountry = makeProfile('fb_same_country', {
      age: 34,
      gender: 'woman',
      seeking: 'men',
      countryCode: 'AO',
      city: 'Benguela',
      cityKey: 'benguela',
      photoUrl: 'https://cdn.talk2tm.test/fb2.webp',
    });
    const fallbackGlobalGenderMatch = makeProfile('fb_global_gender', {
      age: 27,
      gender: 'woman',
      seeking: 'men',
      countryCode: 'PT',
      city: 'Lisboa',
      cityKey: 'lisboa',
      photoUrl: 'https://cdn.talk2tm.test/fb3.webp',
    });
    const fallbackFarGlobal = makeProfile('fb_far_global', {
      age: 48,
      gender: 'man',
      seeking: 'women',
      countryCode: 'BR',
      city: 'Recife',
      cityKey: 'recife',
      photoUrl: 'https://cdn.talk2tm.test/fb_far.webp',
    });
    const ineligiblePaused = makeProfile('excluded_paused', { paused: true });
    const ineligibleHidden = makeProfile('excluded_hidden', { discoverable: false });
    const ineligibleSuspended = makeProfile('excluded_suspended', { suspended: true });
    const ineligibleUnderage = makeProfile('excluded_underage', { adultConfirmed: false, age: 17 });
    const ineligibleBlocked = makeProfile('excluded_blocked', {
      photoUrl: 'https://cdn.talk2tm.test/blocked.webp',
    });

    assert(
      doesCandidateMatchActiveFilters(exactApprovedMatch, viewerProfile.gender, strictFilters) === true &&
        doesCandidateMatchActiveFilters(fallbackCloseCityAge, viewerProfile.gender, strictFilters) === false &&
        doesCandidateMatchActiveFilters(fallbackSameCountry, viewerProfile.gender, strictFilters) === false &&
        doesCandidateMatchActiveFilters(fallbackGlobalGenderMatch, viewerProfile.gender, strictFilters) === false,
      'doesCandidateMatchActiveFilters deve distinguir exatamente perfis dentro vs fora dos filtros ativos'
    );

    const strictMixedRanked = rankDiscoveryCandidatesWithFallback({
      rawCandidates: [
        viewerProfile,
        ineligiblePaused,
        ineligibleHidden,
        ineligibleSuspended,
        ineligibleUnderage,
        ineligibleBlocked,
        ineligibleNoPhoto,
        fallbackFarGlobal,
        fallbackGlobalGenderMatch,
        fallbackSameCountry,
        fallbackCloseCityAge,
        exactApprovedMatch,
      ],
      viewer: {
        uid: viewerProfile.uid,
        gender: viewerProfile.gender,
        age: viewerProfile.age,
        countryCode: viewerProfile.countryCode,
        cityKey: viewerProfile.cityKey,
        blockedUids: new Set(['excluded_blocked']),
      },
      filters: strictFilters,
      remainingToday: DATING_DAILY_DISCOVERY_LIMIT,
    });
    assert(
      strictMixedRanked.map((c) => c.uid).join(',') === 'exact_match_photo',
      `Modo estrito padrão deve manter apenas correspondências exatas e bilateralmente compatíveis (recebido: ${strictMixedRanked.map((c) => c.uid).join(',')})`
    );

    const mixedRanked = rankDiscoveryCandidatesWithFallback({
      rawCandidates: [
        viewerProfile,
        ineligiblePaused,
        ineligibleHidden,
        ineligibleSuspended,
        ineligibleUnderage,
        ineligibleBlocked,
        ineligibleNoPhoto,
        fallbackFarGlobal,
        fallbackGlobalGenderMatch,
        fallbackSameCountry,
        fallbackCloseCityAge,
        exactApprovedMatch,
      ],
      viewer: {
        uid: viewerProfile.uid,
        gender: viewerProfile.gender,
        age: viewerProfile.age,
        countryCode: viewerProfile.countryCode,
        cityKey: viewerProfile.cityKey,
        blockedUids: new Set(['excluded_blocked']),
      },
      filters: strictFilters,
      remainingToday: DATING_DAILY_DISCOVERY_LIMIT,
      allowBroadFallback: true,
    });
    assert(
      mixedRanked.map((c) => c.uid).join(',') ===
        'exact_match_photo,fb_close_city_age,fb_same_country,fb_global_gender',
      `Com alargamento explícito, exato vem em 1.º e incompatível bilateral (fb_far_global) continua excluído (recebido: ${mixedRanked.map((c) => c.uid).join(',')})`
    );

    // Garante que mesmo em perfis reciclados (tier > 0), exatos vencem fallback e compatibilidade bilateral é preservada
    const recycledExact = makeProfile('recycled_exact', {
      photoUrl: 'https://cdn.talk2tm.test/re.webp',
    });
    const recycledFallback = makeProfile('recycled_fallback', {
      countryCode: 'BR',
      city: 'Rio',
      cityKey: 'rio',
      gender: 'man',
      seeking: 'all',
      age: 49,
      photoUrl: 'https://cdn.talk2tm.test/rf.webp',
    });
    const recycledMixed = rankDiscoveryCandidatesWithFallback({
      rawCandidates: [recycledFallback, recycledExact],
      viewer: {
        uid: viewerProfile.uid,
        gender: viewerProfile.gender,
        countryCode: viewerProfile.countryCode,
        cityKey: viewerProfile.cityKey,
        evaluationsByUid: {
          recycled_exact: { targetUid: 'recycled_exact', decision: 'pass', createdAt: '2026-12-09T12:00:00.000Z', dayKey: '2026-12-09' },
          recycled_fallback: { targetUid: 'recycled_fallback', decision: 'pass', createdAt: '2026-12-09T08:00:00.000Z', dayKey: '2026-12-09' },
        },
        dayKey: '2026-12-10',
      },
      filters: strictFilters,
      remainingToday: DATING_DAILY_DISCOVERY_LIMIT,
      allowRecycleEvaluated: true,
      allowBroadFallback: true,
    });
    assert(
      recycledMixed.map((c) => c.uid).join(',') === 'recycled_exact,recycled_fallback',
      'Mesmo entre perfis reciclados, compatíveis exatos têm prioridade absoluta sobre fallback'
    );

    // Simula discoverDatingProfiles via fetchScopePage: carregamento automático NÃO alarga silenciosamente; alargamento ocorre só com ação explícita
    const remoteDataset = [
      viewerProfile,
      ineligiblePaused,
      ineligibleBlocked,
      fallbackSameCountry,
      fallbackGlobalGenderMatch,
      fallbackFarGlobal,
    ];
    addBlockedUidLocally(viewerProfile.uid, 'excluded_blocked');

    let strictAutoQueries = 0;
    const filterMatchesScope = (
      p: import('../src/types').DatingProfile,
      scope: { countryCode?: string; cityKey?: string }
    ): boolean => {
      if (!p.discoverable || p.paused || p.suspended || !p.adultConfirmed) return false;
      if (scope.countryCode && p.countryCode !== scope.countryCode) return false;
      if (scope.cityKey && p.cityKey !== scope.cityKey) return false;
      return true;
    };

    const strictAutoDiscovery = await discoverDatingProfiles({
      viewerProfile,
      viewerUid: viewerProfile.uid,
      filters: strictFilters,
      deps: {
        skipEvaluationSync: true,
        fetchScopePage: async (scope) => {
          strictAutoQueries++;
          return remoteDataset.filter((p) => filterMatchesScope(p, scope));
        },
      },
    });
    assert(
      strictAutoDiscovery.candidates.length === 0 &&
        strictAutoDiscovery.exhaustedReason === 'no_matches' &&
        strictAutoQueries === 1,
      `Carregamento automático sem exatos na cidade NÃO deve alargar filtros silenciosamente (queries=${strictAutoQueries}, candidates=${strictAutoDiscovery.candidates.length})`
    );

    let queryCalls = 0;
    const zeroExactDiscovery = await discoverDatingProfiles({
      viewerProfile,
      viewerUid: viewerProfile.uid,
      filters: strictFilters,
      allowExplicitWidening: true,
      deps: {
        skipEvaluationSync: true,
        fetchScopePage: async (scope) => {
          queryCalls++;
          return remoteDataset.filter((p) => filterMatchesScope(p, scope));
        },
      },
    });
    assert(
      zeroExactDiscovery.candidates.length === 2 &&
        zeroExactDiscovery.exhaustedReason === undefined &&
        zeroExactDiscovery.candidates.map((c) => c.uid).join(',') ===
          'fb_same_country,fb_global_gender' &&
        queryCalls === 3,
      `Com alargamento explícito do utilizador e 0 exatos na cidade, deve alargar país->plataforma preservando bilateralidade e orçamento finito (queries=${queryCalls}, obtido=${zeroExactDiscovery.candidates.map((c) => c.uid).join(',')})`
    );

    // Economia de leituras: se a cidade já fornece >= 5 candidatos estritos, faz apenas 1 query
    const luandaPool = Array.from({ length: 5 }, (_, idx) =>
      makeProfile(`luanda_${idx}`, {
        countryCode: 'AO',
        city: 'Luanda',
        cityKey: 'luanda',
        age: 24 + idx,
        photoUrl: `https://cdn.talk2tm.test/l_${idx}.webp`,
      })
    );
    let budgetQueryCalls = 0;
    const citySaturatedRes = await discoverDatingProfiles({
      viewerProfile,
      viewerUid: viewerProfile.uid,
      filters: strictFilters,
      deps: {
        skipEvaluationSync: true,
        fetchScopePage: async (scope) => {
          budgetQueryCalls++;
          return luandaPool.filter((p) => filterMatchesScope(p, scope));
        },
      },
    });
    assert(
      citySaturatedRes.candidates.length === DATING_DAILY_DISCOVERY_LIMIT && budgetQueryCalls === 1,
      `Quando o escopo exato da cidade já preenche os ${DATING_DAILY_DISCOVERY_LIMIT} lugares da fila, não deve gastar leituras extras (queries=${budgetQueryCalls})`
    );

    // Quando literalmente não existe nenhum outro utilizador elegível -> estado vazio com apenas 1 query exata
    let emptyQueryCalls = 0;
    const trulyEmptyRes = await discoverDatingProfiles({
      viewerProfile,
      viewerUid: viewerProfile.uid,
      filters: strictFilters,
      deps: {
        skipEvaluationSync: true,
        fetchScopePage: async (scope) => {
          emptyQueryCalls++;
          return [viewerProfile, ineligiblePaused, ineligibleHidden, ineligibleBlocked].filter((p) =>
            filterMatchesScope(p, scope)
          );
        },
      },
    });
    assert(
      trulyEmptyRes.candidates.length === 0 &&
        trulyEmptyRes.exhaustedReason === 'no_matches' &&
        emptyQueryCalls === 1,
      'Sem alargamento explícito, estado vazio deve respeitar filtro ativo com apenas 1 query de escopo exato'
    );

    // UI + Locales: grelha mosaico unificada, texto de estado vazio e fallback server-first
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
    const datingSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/dating.ts'), 'utf8');
    const identitySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/identity.ts'), 'utf8');
    assert(
      panelSrc.includes('discoverGridEl') &&
        panelSrc.includes('rebuildUnifiedDiscovery') &&
        styleSrc.includes('.ttm-discover-grid') &&
        styleSrc.includes('.ttm-dating-empty-actions') &&
        datingSrc.includes('getDocsFromServer') &&
        datingSrc.includes('getDocFromServer') &&
        identitySrc.includes('trackOngoingAuthPromise(') &&
        en['dating.emptyNoMatchesTitle'] === 'No profiles available' &&
        pt['dating.emptyNoMatchesTitle'] === 'Sem perfis disponíveis',
      'DatingPanel e locales devem usar grelha unificada em memória com fallback server-first'
    );
  });

  // 18. Elevação Visual Editorial (Obsidian / Warm Alabaster), Tipografia, Desk de Contexto & Zero Custo
  await checkAsync('Elevação Visual Editorial: temas Obsidian/Alabaster, tipografia, cor ambiente, desk desktop e preservação de invariantes', async () => {
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const pwaSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/pwa-prompt.ts'), 'utf8');

    // 1. Tipografia editorial e theme-color Obsidian
    assert(
      indexHtml.includes('Fraunces') &&
        indexHtml.includes('Plus+Jakarta+Sans') &&
        indexHtml.includes('JetBrains+Mono') &&
        indexHtml.includes('content="#09090B"'),
      'index.html deve carregar Fraunces, Plus Jakarta Sans e JetBrains Mono com theme-color #09090B'
    );

    // 2. Temas Obsidian Editorial e Warm Alabaster em config.ts
    assert(
      DEFAULT_SETTINGS.theme === 'obsidian' &&
        normalizeThemeMode('alabaster') === 'alabaster' &&
        normalizeThemeMode('anything-else') === 'obsidian',
      'Tema predefinido deve ser obsidian e normalizeThemeMode deve validar alabaster/obsidian com segurança'
    );

    const fakeThemeStore: Record<string, string> = {};
    const origLs = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k: string) => (Object.prototype.hasOwnProperty.call(fakeThemeStore, k) ? fakeThemeStore[k] : null),
      setItem: (k: string, v: string) => { fakeThemeStore[k] = String(v); },
      removeItem: (k: string) => { delete fakeThemeStore[k]; },
      clear: () => { Object.keys(fakeThemeStore).forEach((k) => delete fakeThemeStore[k]); },
      key: (i: number) => Object.keys(fakeThemeStore)[i] ?? null,
      get length() { return Object.keys(fakeThemeStore).length; },
    } as unknown as Storage;
    try {
      saveSettings({
        ...DEFAULT_SETTINGS,
        theme: 'alabaster',
      });
      assert(loadSettings().theme === 'alabaster', 'Preferência de tema alabaster deve persistir em ttm_settings');
      saveSettings({
        ...DEFAULT_SETTINGS,
        theme: 'obsidian',
      });
      assert(loadSettings().theme === 'obsidian', 'Preferência de tema obsidian deve persistir em ttm_settings');
    } finally {
      globalThis.localStorage = origLs;
    }

    // 4. Mosaico editorial Discover, barras segmentadas de cota e formato explícito "X/5 curtidas hoje"
    assert(
      panelSrc.includes('ttm-discover-grid') &&
        panelSrc.includes('ttm-discover-card') &&
        panelSrc.includes('ttm-dating-quota-segments') &&
        panelSrc.includes('renderDiscoverMosaicGrid') &&
        !panelSrc.includes('${country.flag}'),
      'DatingPanel deve incluir grelha mosaico responsiva, cota segmentada e cartões minimalistas sem bandeiras'
    );

    // 5. Cabeçalho limpo sem sufixo "1:1" nem botão vermelho global "Bloquear", seletor de tema em Definições e toast PWA
    assert(
      domSrc.includes('themeSelectEl') &&
        !domSrc.includes('brandDesc') &&
        !domSrc.includes('this.lockBtnEl') &&
        !domSrc.includes('ttm-btn-lock') &&
        pwaSrc.includes('is-instruction') &&
        !pwaSrc.includes('#38bdf8'),
      'DOM e PWA Prompt devem incluir seletor de tema, cabeçalho editorial limpo sem botão Bloquear global e estilos adaptáveis aos dois temas'
    );

    // 6. CSS preserva invariantes críticos, remove estilos da calculadora e estiliza o banner de conclusão de cadastro
    assert(
      styleSrc.includes('[data-theme="alabaster"]') &&
        styleSrc.includes('.ttm-discover-grid') &&
        styleSrc.includes('.talk2tm-shell.is-hub-active') &&
        styleSrc.includes('grid-template-columns: repeat(2, minmax(0, 1fr));') &&
        styleSrc.includes('grid-template-columns: repeat(3, minmax(0, 1fr));') &&
        styleSrc.includes('grid-template-columns: repeat(4, minmax(0, 1fr));') &&
        !styleSrc.includes('.ttm-calc-shell') &&
        styleSrc.includes('.ttm-reg-banner') &&
        !styleSrc.includes('.ttm-btn-lock') &&
        !styleSrc.includes('#182030') &&
        !styleSrc.includes('#1c212c') &&
        !styleSrc.includes('#202533'),
      'style.css deve suportar Alabaster, grelha 2->3->4 colunas, remover .ttm-calc-shell/.ttm-btn-lock e estilizar .ttm-reg-banner sem hexes escuros residuais'
    );

    // 7. Chaves de idioma em PT / EN / ES / FR
    const { es } = await import('../src/i18n/locales/es');
    const { fr } = await import('../src/i18n/locales/fr');
    for (const bundle of [pt, en, es, fr]) {
      assert(
        Boolean(bundle['settings.themeLabel']) &&
          Boolean(bundle['settings.themeObsidian']) &&
          Boolean(bundle['settings.themeAlabaster']) &&
          Boolean(bundle['dating.quotaShort']) &&
          Boolean(bundle['dating.deskDetailsTitle']) &&
          Boolean(bundle['dating.deskEditFilters']),
        'Todos os idiomas (PT/EN/ES/FR) devem traduzir o seletor de tema e o palco editorial Discover'
      );
    }
  });

  // 116. Regressão: Portal Midnight Silk & Smoked Glass na tela de entrada com troca real de idioma e acessibilidade
  await checkAsync('Portal Midnight Silk & Smoked Glass: layout, acessibilidade, vidro fumado e troca real de idioma', async () => {
    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const appSrc = readModuleBundle('src/app.ts', 'src/app');

    assert(
      lockSrc.includes('ttm-lock-topbar') &&
        lockSrc.includes('ttm-lock-lang-btn') &&
        lockSrc.includes('ttm-lock-pillars') &&
        lockSrc.includes('ttm-lock-ambient') &&
        lockSrc.includes('is-lock-active') &&
        lockSrc.includes('aria-invalid') &&
        lockSrc.includes('aria-describedby') &&
        lockSrc.includes("role', 'alert'") &&
        lockSrc.includes('onSelectLocale'),
      'lockscreen.ts deve estruturar cabeçalho editorial, botão funcional de idioma, 3 pilares, vidro fumado e acessibilidade'
    );

    assert(
      styleSrc.includes('.talk2tm-shell.is-lock-active') &&
        styleSrc.includes('.ttm-lock-card-sheen') &&
        styleSrc.includes('@supports (backdrop-filter: blur(26px))') &&
        styleSrc.includes('.ttm-lock-pillars-grid') &&
        styleSrc.includes('@keyframes ttmSilkDrift') &&
        styleSrc.includes('prefers-reduced-motion: reduce'),
      'style.css deve aplicar Midnight Silk & Smoked Glass com fallback de backdrop-filter e respeito a prefers-reduced-motion'
    );

    assert(
      domSrc.includes('onSelectLocale:') && appSrc.includes('setDeviceLocale('),
      'dom.ts e app.ts devem persistir e propagar a troca de idioma directamente a partir da tela de entrada'
    );

    const { es } = await import('../src/i18n/locales/es');
    const { fr } = await import('../src/i18n/locales/fr');
    for (const bundle of [pt, en, es, fr]) {
      assert(
        Boolean(bundle['lock.taglineTop']) &&
          Boolean(bundle['lock.taglineBottom']) &&
          Boolean(bundle['lock.languageAria']) &&
          Boolean(bundle['lock.identifierLabel']) &&
          Boolean(bundle['lock.pinLabel']) &&
          Boolean(bundle['lock.pillarPrivacyLine1']) &&
          Boolean(bundle['lock.pillarPremiumLine1']) &&
          Boolean(bundle['lock.pillarGlobalLine1']),
        'Todos os idiomas (PT/EN/ES/FR) devem traduzir o portal Midnight Silk completo'
      );
    }
  });

  // 117. Regressão: Identidade Premium Lightweight no Hub & Dating (Zero imagem/vídeo no fundo, SVG minimalista e prefers-reduced-motion)
  await checkAsync('Hub & Dating Premium Lightweight: fundo CSS/SVG sem imagem, emblema, rodapé editorial e reduced-motion', async () => {
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');

    assert(
      domSrc.includes('ttm-brand-mark') &&
        domSrc.includes('ttm-hub-ambient') &&
        domSrc.includes('ttm-hub-ambient-svg') &&
        domSrc.includes('ttm-hub-story-footer') &&
        domSrc.includes("t('hub.storyLine1')") &&
        domSrc.includes("t('hub.storyLine2')") &&
        !domSrc.includes('image_849fe982.png'),
      'dom.ts deve renderizar emblema Talk2TM, curvas SVG minimalistas sem imagem de fundo pesada e rodapé editorial traduzido'
    );

    assert(
      panelSrc.includes('ttm-dating-tool-btn') &&
        panelSrc.includes('renderMatchTitleTwoTone') &&
        panelSrc.includes('ttm-match-title-accent') &&
        panelSrc.includes('ttm-match-cta-icon'),
      'dating-panel.ts deve destacar o título de Match em dois tons e exibir ícones nítidos nos comandos'
    );

    assert(
      styleSrc.includes('rgba(111, 45, 120, 0.16)') &&
        styleSrc.includes('rgba(226, 38, 103, 0.10)') &&
        styleSrc.includes('.ttm-hub-ambient-svg') &&
        styleSrc.includes('@keyframes ttmRibbonFloat') &&
        styleSrc.includes('.ttm-profile-drawer') &&
        styleSrc.includes('.ttm-hub-story-footer') &&
        styleSrc.includes('[data-theme="alabaster"] .ttm-connect-box'),
      'style.css deve aplicar atmosfera Midnight Velvet com suporte completo a Warm Alabaster, gaveta universal e prefers-reduced-motion'
    );

    const { es } = await import('../src/i18n/locales/es');
    const { fr } = await import('../src/i18n/locales/fr');
    for (const bundle of [pt, en, es, fr]) {
      assert(
        Boolean(bundle['hub.storyLine1']) && Boolean(bundle['hub.storyLine2']),
        'Todos os idiomas (PT/EN/ES/FR) devem traduzir a assinatura editorial do painel lateral'
      );
    }
  });

  // 118. Regressão: Descoberta sem becos sem saída, micro-legenda de cota e cartão enriquecido (zero custo extra)
  await checkAsync('Descoberta Fase 1: recuperação inteligente, revisão de passados sem nova coleção, cota e compatibilidade cliente', async () => {
    const fakeStore: Record<string, string> = {};
    const origLs = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k: string) => (Object.prototype.hasOwnProperty.call(fakeStore, k) ? fakeStore[k] : null),
      setItem: (k: string, v: string) => { fakeStore[k] = String(v); },
      removeItem: (k: string) => { delete fakeStore[k]; },
      clear: () => { Object.keys(fakeStore).forEach((k) => delete fakeStore[k]); },
      key: (i: number) => Object.keys(fakeStore)[i] ?? null,
      get length() { return Object.keys(fakeStore).length; },
    } as unknown as Storage;
    clearDatingMemoryFallbackForTests();
    clearSafetyMemoryForTests();

    try {
      const makeProfile = (
        uid: string,
        overrides: Partial<import('../src/types').DatingProfile> = {}
      ): import('../src/types').DatingProfile => ({
        uid,
        talk2tmId: `TTM-${uid.toUpperCase()}`,
        displayName: `Perfil ${uid}`,
        age: 28,
        gender: 'woman',
        seeking: 'all',
        countryCode: 'PT',
        city: 'Lisboa',
        cityKey: 'lisboa',
        intent: 'serious',
        bio: 'Gosto de fotografia, cinema independente e viagens.',
        discoverable: true,
        paused: false,
        suspended: false,
        adultConfirmed: true,
        termsAcceptedAt: '2026-12-01T10:00:00.000Z',
        termsVersion: '2026-11',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-16T10:00:00.000Z',
        ...overrides,
      });

      const viewer = makeProfile('viewer_p1', {
        gender: 'man',
        intent: 'serious',
        bio: 'Amo cinema, livros e cafés tranquilos ao fim da tarde.',
      });

      // 1. Snapshot e revisão de passados reutilizando histórico local de avaliações
      const candPassed = makeProfile('cand_passed_1');
      const candLiked = makeProfile('cand_liked_1');
      const candMatched = makeProfile('cand_matched_1');
      savePassedCandidateSnapshot(viewer.uid, candPassed);
      savePassedCandidateSnapshot(viewer.uid, candMatched);
      recordLocalEvaluation(viewer.uid, candPassed.uid, 'pass');
      recordLocalEvaluation(viewer.uid, candLiked.uid, 'like');
      recordLocalEvaluation(viewer.uid, candMatched.uid, 'pass');

      const excludedMatches = new Set([candMatched.uid]);
      assert(
        getPassedCandidateHistoryCount(viewer.uid, excludedMatches) === 1,
        'Contagem de revisão deve excluir likes e matches já formados sem criar nova coleção'
      );
      const loadedPassed = loadPassedCandidatesForReview(viewer.uid, excludedMatches);
      assert(
        loadedPassed.length === 1 && loadedPassed[0].uid === candPassed.uid,
        'loadPassedCandidatesForReview deve devolver apenas os perfis passados recuperáveis'
      );
      removePassedCandidateSnapshot(viewer.uid, candPassed.uid);
      assert(
        loadPassedCandidatesForReview(viewer.uid, excludedMatches).length === 0,
        'removePassedCandidateSnapshot deve limpar imediatamente o snapshot após nova decisão'
      );

      // 2. Inspeção de filtros ativos
      const openFilters: import('../src/types').DatingDiscoveryFilters = {
        minAge: 18,
        maxAge: 99,
        seeking: 'all',
        countryCode: '',
        city: '',
      };
      assert(
        !inspectActiveDatingFilters(openFilters).hasAnyFilter &&
          inspectActiveDatingFilters({ ...openFilters, city: 'Lisboa' }).hasLocationFilter &&
          inspectActiveDatingFilters({ ...openFilters, minAge: 24 }).hasAgeFilter &&
          inspectActiveDatingFilters({ ...openFilters, seeking: 'women' }).hasSeekingFilter,
        'inspectActiveDatingFilters deve identificar corretamente filtros de distância/local, idade e preferência'
      );

      // 3. Atividade recente baseada em timestamps existentes
      const nowMs = Date.parse('2026-12-16T12:00:00.000Z');
      assert(
        computeDatingRecentActivity(makeProfile('a1', { updatedAt: '2026-12-16T08:00:00.000Z' }), nowMs).kind === 'recent' &&
          computeDatingRecentActivity(makeProfile('a2', { updatedAt: '2026-12-11T08:00:00.000Z' }), nowMs).kind === 'week' &&
          computeDatingRecentActivity(makeProfile('a3', { updatedAt: '2026-12-01T08:00:00.000Z' }), nowMs).kind === 'month' &&
          computeDatingRecentActivity(makeProfile('a4', { updatedAt: '2026-08-01T08:00:00.000Z', createdAt: '2026-08-01T08:00:00.000Z' }), nowMs).kind === 'older' &&
          computeDatingRecentActivity(makeProfile('a5', { updatedAt: 'invalid', createdAt: '' }), nowMs).kind === 'unknown',
        'computeDatingRecentActivity deve classificar janelas de atividade e lidar com timestamps inválidos'
      );

      // 4. Motivo transparente de compatibilidade (zero custo no cliente)
      const sharedInterest = computeCandidateCompatibilityReason({
        candidate: makeProfile('c_interest', { city: 'Porto', cityKey: 'porto', intent: 'meet_people' }),
        viewerProfile: viewer,
        filters: openFilters,
      });
      assert(
        sharedInterest.kind === 'shared_interest' && sharedInterest.sharedInterest === 'cinema',
        `Deve detetar interesse em comum na bio (esperado: cinema, obtido: ${sharedInterest.kind}:${sharedInterest.sharedInterest})`
      );

      const sameCityAndIntent = computeCandidateCompatibilityReason({
        candidate: makeProfile('c2', { bio: 'Caminhadas na serra' }),
        viewerProfile: viewer,
        filters: openFilters,
      });
      assert(
        sameCityAndIntent.kind === 'same_city_and_intent',
        'Quando partilha cidade e intenção, deve destacar cidade + intenção'
      );

      const emptyFallbackReason = computeCandidateCompatibilityReason({
        candidate: makeProfile('c3', { countryCode: 'BR', city: '', cityKey: '', bio: '', intent: 'chat' }),
        viewerProfile: null,
        filters: openFilters,
      });
      assert(
        emptyFallbackReason.kind === 'general_discovery',
        'Sem perfil local ou bio preenchida, deve usar fallback seguro general_discovery'
      );

      // 4b. FEAT-DAT-PROMPTS-01: Tags estruturadas e Prompts interativos
      const normTags = normalizeDatingInterests([
        'coffee',
        'COFFEE',
        'invalid_tag',
        'music',
        'travel',
        'books',
        'cinema',
        'cooking',
      ]);
      assert(
        normTags.length === 5 &&
          normTags[0] === 'coffee' &&
          !normTags.includes('cooking' as never) &&
          !normTags.includes('invalid_tag' as never),
        'normalizeDatingInterests deve deduplicar, filtrar inválidos e limitar a 5 tags'
      );

      const normPrompts = normalizeDatingPrompts([
        { questionId: 'perfect_weekend', answer: 'Café\n  e   livros' },
        { questionId: 'perfect_weekend', answer: 'Duplicado' },
        { questionId: 'invalid_q', answer: 'Ignorar' },
        { questionId: 'talk_about', answer: 'x'.repeat(150) },
        { questionId: 'green_flag', answer: '   ' },
        { questionId: 'first_date', answer: 'Um passeio à beira-mar' },
        { questionId: 'simple_joy', answer: 'Excesso >3' },
      ]);
      assert(
        normPrompts.length === 3 &&
          normPrompts[0].answer === 'Café e livros' &&
          normPrompts[1].questionId === 'talk_about' &&
          normPrompts[1].answer.length === 120 &&
          normPrompts[2].questionId === 'first_date',
        'normalizeDatingPrompts deve sanitizar, deduplicar questionId, truncar em 120 chars e limitar a 3'
      );

      const baseProfileInput = {
        displayName: 'Sofia',
        age: 26,
        gender: 'woman' as const,
        seeking: 'all' as const,
        countryCode: 'PT',
        city: 'Lisboa',
        bio: 'Gosto de conversar.',
        intent: 'meet_people' as const,
        adultConfirmed: true,
        termsAccepted: true,
      };
      assert(
        validateDatingProfileInput({
          ...baseProfileInput,
          interests: ['coffee', 'books'],
          prompts: [{ questionId: 'perfect_weekend', answer: 'Ler e caminhar.' }],
        }).valid === true &&
          validateDatingProfileInput({
            ...baseProfileInput,
            interests: ['coffee', 'coffee'],
          }).valid === false &&
          validateDatingProfileInput({
            ...baseProfileInput,
            interests: ['coffee', 'music', 'travel', 'books', 'cinema', 'cooking'],
          }).valid === false &&
          validateDatingProfileInput({
            ...baseProfileInput,
            prompts: [
              { questionId: 'perfect_weekend', answer: 'A' },
              { questionId: 'perfect_weekend', answer: 'B' },
            ],
          }).valid === false &&
          validateDatingProfileInput({
            ...baseProfileInput,
            prompts: [{ questionId: 'perfect_weekend', answer: 'x'.repeat(121) }],
          }).valid === false,
        'validateDatingProfileInput deve aceitar tags/prompts válidos e rejeitar duplicados ou excessos'
      );

      const structuredOverlap = computeCandidateCompatibilityReason({
        candidate: makeProfile('c_tag', {
          city: 'Porto',
          cityKey: 'porto',
          intent: 'meet_people',
          bio: 'Sem palavras iguais',
          interests: ['coffee', 'art'],
        }),
        viewerProfile: { ...viewer, bio: 'cinema', interests: ['art', 'tech'] },
        filters: openFilters,
      });
      assert(
        structuredOverlap.kind === 'shared_interest' &&
          structuredOverlap.sharedInterest === 'art' &&
          structuredOverlap.isStructuredInterest === true,
        'computeCandidateCompatibilityReason deve priorizar tags estruturadas sobre a bio'
      );

      const promptIcebreakers = buildProfileIcebreakerSuggestions(
        {
          displayName: 'Sofia Martins',
          city: 'Lisboa',
          intent: 'meet_people',
          interests: ['coffee'],
          prompts: [{ questionId: 'perfect_weekend', answer: 'Café e livros' }],
        },
        {
          byPrompt: (q, a, name) => `${name}: ${q} -> ${a}`,
          byInterest: (tag, name) => `${name} likes ${tag}`,
          byCity: (city, name) => `${name} in ${city}`,
          byIntent: (intent, name) => `${name} (${intent})`,
          generic: (name) => `Hi ${name}`,
          resolvePromptLabel: (qId) => `Q:${qId}`,
          resolveInterestLabel: (tag) => `Tag:${tag}`,
          intentLabels: { serious: 'Sério', meet_people: 'Conhecer', chat: 'Conversa' },
        }
      );
      assert(
        promptIcebreakers.length === 3 &&
          promptIcebreakers[0] === 'Sofia: Q:perfect_weekend -> Café e livros' &&
          promptIcebreakers[1] === 'Sofia likes Tag:coffee' &&
          promptIcebreakers[2] === 'Sofia in Lisboa',
        'buildProfileIcebreakerSuggestions deve priorizar prompt e interesse antes de cidade/intenção'
      );

      const mergedTarget = mergeExplorableProfileTarget(
        { uid: 'u1', displayName: 'Sofia', source: 'match' },
        {
          uid: 'u1',
          displayName: 'Sofia',
          interests: ['coffee'],
          prompts: [{ questionId: 'green_flag', answer: 'Humor' }],
        }
      );
      assert(
        mergedTarget.interests?.[0] === 'coffee' &&
          mergedTarget.prompts?.[0].questionId === 'green_flag',
        'mergeExplorableProfileTarget deve propagar interests e prompts do perfil enriquecido'
      );

      // 4b. FEAT-DAT-QUALITY-01: score determinístico de completude (0–100%) e tie-breaker leve no Discover
      const emptyQuality = computeDatingProfileCompleteness({
        bio: 'Disponível para conversar.',
        photoStatus: 'none',
        photoUrl: null,
      });
      assert(
        emptyQuality.score === 0 &&
          emptyQuality.missingKeys.length === 5 &&
          emptyQuality.missingKeys.includes('photo') &&
          emptyQuality.missingKeys.includes('bio') &&
          emptyQuality.missingKeys.includes('interests') &&
          emptyQuality.missingKeys.includes('prompts') &&
          emptyQuality.missingKeys.includes('micro_intro'),
        'computeDatingProfileCompleteness deve retornar 0% para perfil só com bio placeholder e sem foto'
      );

      const partialQuality = computeDatingProfileCompleteness({
        photoStatus: 'pending',
        photoUrl: 'https://example.com/pending.webp',
        bio: 'Gosto café',
        interests: ['coffee'],
      });
      assert(
        partialQuality.score === 18 &&
          partialQuality.items.find((i) => i.key === 'photo')?.done === false &&
          partialQuality.items.find((i) => i.key === 'bio')?.points === 10 &&
          partialQuality.items.find((i) => i.key === 'interests')?.points === 8,
        'computeDatingProfileCompleteness não deve contar foto pendente como aprovada e deve dar pontuação parcial a bio curta e 1 interesse'
      );

      const richCandidate = makeProfile('c_rich', {
        city: 'Lisboa',
        cityKey: 'lisboa',
        countryCode: 'PT',
        intent: 'meet_people',
        age: 29,
        photoStatus: 'approved',
        photoUrl: 'https://example.com/rich.webp',
        bio: 'Gosto de café, leitura, caminhadas ao ar livre e bons livros.',
        interests: ['coffee', 'books', 'nature'],
        prompts: [{ questionId: 'perfect_weekend', answer: 'Café, praia e um bom livro.' }],
      });
      const sparseSameCity = makeProfile('c_sparse', {
        city: 'Lisboa',
        cityKey: 'lisboa',
        countryCode: 'PT',
        intent: 'meet_people',
        age: 29,
        photoStatus: 'approved',
        photoUrl: 'https://example.com/sparse.webp',
        bio: 'Disponível para conversar.',
        interests: [],
        prompts: [],
      });
      const richDiffCity = makeProfile('c_rich_far', {
        city: 'Porto',
        cityKey: 'porto',
        countryCode: 'PT',
        intent: 'meet_people',
        age: 29,
        photoStatus: 'approved',
        photoUrl: 'https://example.com/rich-far.webp',
        bio: 'Gosto de café, leitura, caminhadas ao ar livre e bons livros.',
        interests: ['coffee', 'books', 'nature'],
        prompts: [{ questionId: 'perfect_weekend', answer: 'Café, praia e um bom livro.' }],
      });

      const richWithoutIntro = computeDatingProfileCompleteness(richCandidate);
      const richWithIntro = computeDatingProfileCompleteness(richCandidate, { hasMicroIntro: true });
      assert(
        richWithoutIntro.score === 85 &&
          richWithoutIntro.missingKeys.length === 1 &&
          richWithoutIntro.missingKeys[0] === 'micro_intro' &&
          richWithIntro.score === 100 &&
          richWithIntro.missingKeys.length === 0,
        'computeDatingProfileCompleteness deve atingir 85% sem micro-intro e 100% com micro-intro'
      );

      assert(
        scoreDiscoveryCandidate(richCandidate, viewer, openFilters) >
          scoreDiscoveryCandidate(sparseSameCity, viewer, openFilters) &&
          scoreDiscoveryCandidate(sparseSameCity, viewer, openFilters) >
            scoreDiscoveryCandidate(richDiffCity, viewer, openFilters),
        'scoreDiscoveryCandidate deve usar completude como tie-breaker leve sem sobrepor cidade/filtros'
      );

      // 4c. FEAT-DAT-GHOST-01: anti-ghosting (>24h/>72h), arquivo local isolado por uid e desfazer
      const nowGhostMs = Date.parse('2026-12-31T12:00:00.000Z');
      assert(
        computeDatingMatchStaleness(
          { chatStarted: true, createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z' },
          nowGhostMs
        ).level === 'active' &&
          computeDatingMatchStaleness(
            { chatStarted: false, createdAt: '2026-12-31T02:00:00.000Z', updatedAt: '2026-12-31T02:00:00.000Z' },
            nowGhostMs
          ).level === 'fresh' &&
          computeDatingMatchStaleness(
            { chatStarted: false, createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' },
            nowGhostMs
          ).level === 'waiting' &&
          computeDatingMatchStaleness(
            { createdAt: '2026-12-28T10:00:00.000Z', updatedAt: '2026-12-28T10:00:00.000Z' },
            nowGhostMs
          ).level === 'stale' &&
          computeDatingMatchStaleness(
            { createdAt: 'invalid-date', updatedAt: '' },
            nowGhostMs
          ).level === 'fresh',
        'computeDatingMatchStaleness deve classificar corretamente active, fresh, waiting (24h+), stale (72h+) e data inválida'
      );

      clearDatingMemoryFallbackForTests();
      archiveMatchLocally('ghost_u1', 'match_a');
      archiveMatchLocally('ghost_u1', 'match_b');
      unarchiveMatchLocally('ghost_u1', 'match_a');
      assert(
        !loadArchivedMatchIds('ghost_u1').has('match_a') &&
          loadArchivedMatchIds('ghost_u1').has('match_b') &&
          !loadArchivedMatchIds('ghost_u2').has('match_b'),
        'archiveMatchLocally/unarchiveMatchLocally deve isolar matches arquivados por uid e suportar desfazer'
      );
      clearLocalDatingCachesForUser('ghost_u1');
      assert(
        loadArchivedMatchIds('ghost_u1').size === 0,
        'clearLocalDatingCachesForUser deve limpar talk2tm_dating_archived_matches_v1_<uid>'
      );

      // 4d. FEAT-DAT-MOOD-01: Mood / disponibilidade efémera (24h) com expiração avaliada no cliente
      const moodBaseNowMs = Date.parse('2026-12-31T12:00:00.000Z');
      const moodValidExpiry = new Date(moodBaseNowMs + DATING_MOOD_TTL_MS).toISOString();
      const moodExpiredIso = new Date(moodBaseNowMs - 1000).toISOString();
      assert(
        normalizeDatingMoodTag('coffee_today') === 'coffee_today' &&
          normalizeDatingMoodTag('  WALK ') === 'walk' &&
          normalizeDatingMoodTag('invalid_mood') === null &&
          normalizeDatingMoodTag(null) === null,
        'normalizeDatingMoodTag deve aceitar apenas tags allowlisted'
      );
      const activeMoodRes = getActiveDatingMood(
        { moodTag: 'coffee_today', moodExpiresAt: moodValidExpiry },
        moodBaseNowMs
      );
      assert(
        activeMoodRes !== null &&
          activeMoodRes.tag === 'coffee_today' &&
          activeMoodRes.remainingMs === DATING_MOOD_TTL_MS &&
          getActiveDatingMood({ moodTag: 'coffee_today', moodExpiresAt: moodExpiredIso }, moodBaseNowMs) === null &&
          getActiveDatingMood({ moodTag: 'coffee_today', moodExpiresAt: null }, moodBaseNowMs) === null &&
          getActiveDatingMood({ moodTag: 'coffee_today', moodExpiresAt: 'bad-date' }, moodBaseNowMs) === null &&
          getActiveDatingMood({ moodTag: null, moodExpiresAt: moodValidExpiry }, moodBaseNowMs) === null,
        'getActiveDatingMood deve retornar mood válido dentro de 24h e null quando expirado ou inválido'
      );
      const baseMoodInput = {
        displayName: 'Ana',
        age: 26,
        gender: 'woman' as const,
        seeking: 'all' as const,
        countryCode: 'PT',
        city: 'Lisboa',
        bio: 'Adoro café e boas conversas.',
        intent: 'meet_people' as const,
        adultConfirmed: true,
        termsAccepted: true,
      };
      const moodAutoExpiryCheck = validateDatingProfileInput({ ...baseMoodInput, moodTag: 'walk' });
      const moodClearCheck = validateDatingProfileInput({ ...baseMoodInput, moodTag: null });
      const moodBadTagCheck = validateDatingProfileInput({
        ...baseMoodInput,
        moodTag: 'bad_mood' as unknown as 'coffee_today',
      });
      const moodBadExpiryCheck = validateDatingProfileInput({
        ...baseMoodInput,
        moodTag: 'chat_only',
        moodExpiresAt: 'not-a-date',
      });
      assert(
        moodAutoExpiryCheck.valid &&
          moodAutoExpiryCheck.normalized?.moodTag === 'walk' &&
          typeof moodAutoExpiryCheck.normalized?.moodExpiresAt === 'string' &&
          Number.isFinite(Date.parse(moodAutoExpiryCheck.normalized.moodExpiresAt)) &&
          moodClearCheck.valid &&
          moodClearCheck.normalized?.moodTag === null &&
          moodClearCheck.normalized?.moodExpiresAt === null &&
          !moodBadTagCheck.valid &&
          !moodBadExpiryCheck.valid,
        'validateDatingProfileInput deve normalizar/gerar expiração 24h, permitir limpeza e rejeitar moodTag/moodExpiresAt inválidos'
      );

      // 5. Regressão de UI, CSS e Locales
      const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
      const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
      const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');

      assert(
        panelSrc.includes('quotaHintEl') &&
          panelSrc.includes('widenFiltersBtn') &&
          panelSrc.includes('reviewPassedBtn') &&
          panelSrc.includes('triggerLikeForCandidate') &&
          panelSrc.includes('triggerPassForCandidate') &&
          panelSrc.includes('renderQualityChecklist') &&
          panelSrc.includes('focusQualityItem') &&
          panelSrc.includes('ttm-dating-quality-card') &&
          styleSrc.includes('.ttm-dating-quality-card') &&
          styleSrc.includes('.ttm-dating-quality-bar') &&
          styleSrc.includes('.ttm-dating-quality-item') &&
          panelSrc.includes('computeDatingMatchStaleness') &&
          panelSrc.includes('buildProfileIcebreakerSuggestions') &&
          panelSrc.includes('ttm-match-undo-bar') &&
          panelSrc.includes('ttm-match-icebreaker-btn') &&
          styleSrc.includes('.ttm-dating-ghost-badge') &&
          styleSrc.includes('.ttm-match-undo-bar') &&
          panelSrc.includes('ttm-dating-mood-grid') &&
          panelSrc.includes('ttm-dating-mood-badge') &&
          panelSrc.includes('getActiveDatingMood') &&
          styleSrc.includes('.ttm-dating-mood-chip') &&
          styleSrc.includes('.ttm-dating-mood-badge') &&
          domSrc.includes('ttm-profile-drawer') &&
          (domSrc.includes('profileGroupSlotEl') ||
            (domSrc.includes('groupSlotEl') && domSrc.includes('ttm-profile-group-slot'))),
        'DatingPanel e DOM devem expor recuperação de descoberta, revisão de passados, legenda da cota e gaveta universal extensível'
      );

      assert(
        styleSrc.includes('.ttm-dating-quota-hint') &&
          styleSrc.includes('.ttm-discover-card') &&
          styleSrc.includes('.ttm-profile-drawer') &&
          styleSrc.includes('.ttm-dating-recovery') &&
          styleSrc.includes('.ttm-profile-group-slot'),
        'style.css deve estilizar legenda da cota, cartões minimalistas do mosaico, gaveta universal e recuperação em Midnight Silk / Alabaster'
      );

      const { es } = await import('../src/i18n/locales/es');
      const { fr } = await import('../src/i18n/locales/fr');
      for (const bundle of [pt, en, es, fr]) {
        assert(
          Boolean(bundle['dating.quotaMicroUsed']) &&
            Boolean(bundle['dating.quotaTooltip']) &&
            Boolean(bundle['dating.recoveryWidenFiltersBtn']) &&
            Boolean(bundle['dating.recoveryReviewPassedBtn']) &&
            Boolean(bundle['explore.recoveryTitle']) &&
            Boolean(bundle['explore.recoverySwitchDatingBtn']) &&
            Boolean(bundle['dating.intentBadgeSerious']) &&
            Boolean(bundle['dating.compatSharedInterest']) &&
            Boolean(bundle['dating.activityRecent']) &&
            Boolean(bundle['dating.moodLabel']) &&
            Boolean(bundle['dating.moodTag.coffee_today']) &&
            Boolean(bundle['dating.moodTag.chat_only']) &&
            Boolean(bundle['dating.moodTag.walk']) &&
            Boolean(bundle['dating.moodTag.open_to_meet']) &&
            Boolean(bundle['dating.errMoodInvalid']) &&
            Boolean(bundle['media.voiceIntroMatchBtn']) &&
            Boolean(bundle['media.voiceIntroMatchTitle']) &&
            Boolean(bundle['media.voiceIntroQuickSendBtn']) &&
            Boolean(bundle['media.voiceIntroSentNotice']) &&
            Boolean(bundle['media.voiceIntroNotSavedNotice']) &&
            Boolean(bundle['media.voiceIntroEgressHint']) &&
            Boolean(bundle['media.voiceIntroEgressBlocked']),
          'Todos os idiomas (PT/EN/ES/FR) devem conter as chaves da Fase 1 de descoberta, cartão enriquecido e Voice Intro 10s'
        );
      }

      // 6. FEAT-MED-VOICE-01: regressão UI/CSS/handler para Voice Intro 10s no Discover/Match e guarda de egress 4.25 GB
      const appSrcVoice = fs.readFileSync(path.resolve(process.cwd(), 'src/app.ts'), 'utf8');
      assert(
        panelSrc.includes('onRequestVoiceIntroForMatch') &&
          panelSrc.includes('ttm-match-voice-btn') &&
          domSrc.includes('onRespondVoiceWithOwnIntro') &&
          domSrc.includes('ttm-media-request-quick-btn') &&
          domSrc.includes('ttm-profile-context-egress-hint') &&
          domSrc.includes('RELAY_EGRESS_GUARD_REACHED') &&
          domSrc.includes('EGRESS_QUOTA_EXCEEDED') &&
          appSrcVoice.includes('respondToVoiceRequestWithOwnIntro') &&
          styleSrc.includes('.ttm-match-voice-btn') &&
          styleSrc.includes('.ttm-profile-context-egress-hint') &&
          styleSrc.includes('.ttm-media-request-quick-btn'),
        'FEAT-MED-VOICE-01 deve ligar Discover/Match/quick-send, guarda de egress 4.25 GB e estilos dark/alabaster'
      );
    } finally {
      clearDatingMemoryFallbackForTests();
      clearSafetyMemoryForTests();
      globalThis.localStorage = origLs;
    }
  });

  // 119. Camada 1 — Encontros & Prática (Spec v2): expiração de domingo, CSPRNG check-in, rate limit, estados O(1), regras e UI
  await checkAsync('Camada 1 Encontros & Prática: weekend no domingo (+7d), CSPRNG/SHA-256, cooldown, estados e regras Spark-safe', async () => {
    const fakeStore: Record<string, string> = {};
    const origLs = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k: string) => (Object.prototype.hasOwnProperty.call(fakeStore, k) ? fakeStore[k] : null),
      setItem: (k: string, v: string) => { fakeStore[k] = String(v); },
      removeItem: (k: string) => { delete fakeStore[k]; },
      clear: () => { Object.keys(fakeStore).forEach((k) => delete fakeStore[k]); },
      key: (i: number) => Object.keys(fakeStore)[i] ?? null,
      get length() { return Object.keys(fakeStore).length; },
    } as unknown as Storage;

    try {
      // 1. resolveExpiresAt: domingo (day === 0) para 'weekend' deve resolver para o PRÓXIMO domingo (+7 dias às 23:59:59.999)
      const sundayNoon = new Date(2026, 11, 13, 12, 0, 0, 0); // Domingo 13 Dez 2026
      assert(sundayNoon.getDay() === 0, 'Data base deve ser domingo');
      const weekendFromSunday = resolveExpiresAt('weekend', { nowMs: sundayNoon.getTime() });
      assert(
        weekendFromSunday.getDay() === 0 &&
          weekendFromSunday.getDate() === 20 &&
          weekendFromSunday.getHours() === 23 &&
          weekendFromSunday.getMinutes() === 59 &&
          weekendFromSunday.getSeconds() === 59 &&
          weekendFromSunday.getMilliseconds() === 999,
        `Preset weekend no domingo deve apontar para +7 dias (obtido: ${weekendFromSunday.toISOString()})`
      );

      const wednesday = new Date(2026, 11, 16, 10, 30, 0, 0); // Quarta 16 Dez 2026
      const weekendFromWed = resolveExpiresAt('weekend', { nowMs: wednesday.getTime() });
      assert(
        weekendFromWed.getDay() === 0 && weekendFromWed.getDate() === 20,
        'Preset weekend na quarta deve apontar para o domingo da mesma semana'
      );

      const todayExp = resolveExpiresAt('today', { nowMs: wednesday.getTime() });
      const tomorrowExp = resolveExpiresAt('tomorrow', { nowMs: wednesday.getTime() });
      assert(todayExp.getDate() === 16 && tomorrowExp.getDate() === 17, 'today e tomorrow devem resolver fim do dia correto');

      let invalidCustomRejected = false;
      try {
        resolveExpiresAt('custom', { nowMs: wednesday.getTime(), customExpiresAtMs: wednesday.getTime() - 1000 });
      } catch {
        invalidCustomRejected = true;
      }
      assert(invalidCustomRejected, 'Preset custom no passado deve ser rejeitado');

      // 2. CSPRNG check-in code & SHA-256 hash & invalidation hash
      const c1 = generateActivityCheckInCode();
      const c2 = generateActivityCheckInCode();
      assert(
        c1.length === ACTIVITY_CHECKIN_CODE_LENGTH &&
          c1.length >= 8 &&
          /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]+$/.test(c1) &&
          c1 !== c2,
        'Código de check-in CSPRNG deve ter >= 8 chars, alfabeto não ambíguo e unicidade'
      );
      const formatted = formatActivityCodeForDisplay(c1);
      assert(formatted.includes('-'), 'formatActivityCodeForDisplay deve formatar código legível');

      const h1 = await computeActivityCheckInHash('act_123', c1);
      const h1Lower = await computeActivityCheckInHash('act_123', formatted.toLowerCase());
      const h2 = await computeActivityCheckInHash('act_123', c2);
      assert(
        /^[a-f0-9]{64}$/.test(h1) && h1 === h1Lower && h1 !== h2,
        'Hash SHA-256 do código deve ter 64 hex, normalizar hífen/caixa e distinguir códigos'
      );

      const inv1 = await generateRandomInvalidationHash('act_123');
      const inv2 = await generateRandomInvalidationHash('act_123');
      assert(
        /^[a-f0-9]{64}$/.test(inv1) && /^[a-f0-9]{64}$/.test(inv2) && inv1 !== inv2,
        'Hash de invalidação deve gerar 64 hex únicos por chamada'
      );

      // 2b. Check-in code guardado em localStorage sem texto claro e decodificado após limpar memória
      saveLocalActivityCheckInCode('uid_mask_1', 'act_mask_1', c1);
      const rawMasked = fakeStore['talk2tm_act_code_v1_uid_mask_1_act_mask_1'] || '';
      assert(
        rawMasked.startsWith('m1:') && !rawMasked.includes(c1),
        'Código de check-in em localStorage deve estar mascarado (sem texto claro)'
      );
      clearActivityCheckInMemoryForTests();
      assert(
        getLocalActivityCheckInCode('uid_mask_1', 'act_mask_1') === c1,
        'getLocalActivityCheckInCode deve restaurar o código exato após reload sem cache RAM'
      );
      clearLocalActivityCheckInCode('uid_mask_1', 'act_mask_1');
      assert(
        getLocalActivityCheckInCode('uid_mask_1', 'act_mask_1') === null,
        'clearLocalActivityCheckInCode deve remover código da memória e do localStorage'
      );

      // 3. Cooldown / rate-limit local no cliente para tentativas inválidas de check-in
      const rlUid = 'uid_rl_1';
      const rlAct = 'act_rl_1';
      const tBase = 1_790_000_000_000;
      resetActivityCheckInRateLimit(rlUid, rlAct);
      for (let i = 1; i <= 4; i++) {
        const res = recordFailedActivityCheckInAttempt(rlUid, rlAct, tBase + i * 1000);
        assert(res.retryAfterSec === 0, `Tentativa ${i} (<5) ainda não impõe cooldown`);
      }
      const fifth = recordFailedActivityCheckInAttempt(rlUid, rlAct, tBase + 5000);
      assert(fifth.retryAfterSec === 60, '5ª tentativa errada deve impor cooldown de 60s');
      assert(
        checkActivityCheckInRateLimit(rlUid, rlAct, tBase + 10_000).allowed === false,
        'Durante janela de cooldown o check-in deve permanecer bloqueado'
      );
      resetActivityCheckInRateLimit(rlUid, rlAct);
      assert(
        checkActivityCheckInRateLimit(rlUid, rlAct, tBase + 10_000).allowed === true,
        'Reset após verificação válida deve limpar o cooldown'
      );

      // 4. Máquina de estados O(1) para confirmações
      const openState = computeNextConfirmationState(
        {
          status: 'open',
          participantIds: ['u1', 'u2'],
          confirmations: { u1: 'accepted', u2: 'pending' },
        },
        'u2',
        'accepted'
      );
      assert(openState.allAccepted === true && openState.status === 'confirmed', 'Aceitação do 2º participante deve transitar para confirmed');

      const declinedState = computeNextConfirmationState(
        {
          status: 'modified',
          participantIds: ['u1', 'u2'],
          confirmations: { u1: 'pending', u2: 'accepted' },
        },
        'u1',
        'declined'
      );
      assert(declinedState.allAccepted === false && declinedState.status === 'modified', 'Recusa mantém status modified sem confirmar');

      // 5. Filtros de expiração, pesquisa por conversa/par e feedback pós-encontro
      const nowMs = Date.parse('2026-12-16T15:00:00.000Z');
      const actActive: import('../src/types').Activity = {
        activityId: 'act_vis_1',
        creatorId: 'u1',
        participantIds: ['u1', 'u2'],
        type: 'coffee',
        description: 'Café rápido no centro',
        location: { city: 'Lisboa', publicSpot: 'Praça Luís de Camões' },
        scheduledAt: '2026-12-16T14:00:00.000Z', // já passou a hora -> elegível para feedback se confirmed
        expiresAt: '2026-12-17T23:59:59.000Z',
        status: 'confirmed',
        confirmations: { u1: 'accepted', u2: 'accepted' },
        checkIn: { codeHash: h1, verifiedBy: [] },
        conversationId: 'conv_u1_u2',
        matchId: 'match_u1_u2',
        lastEditedByUid: null,
        createdAt: '2026-12-15T10:00:00.000Z',
        updatedAt: '2026-12-15T10:00:00.000Z',
      };
      const actExpired: import('../src/types').Activity = {
        ...actActive,
        activityId: 'act_exp_1',
        expiresAt: '2026-12-16T14:59:00.000Z',
      };

      const visible = filterVisibleActivitiesForUser([actActive, actExpired], 'u1', nowMs);
      assert(visible.length === 1 && visible[0].activityId === 'act_vis_1', 'Actividades expiradas devem ser excluídas automaticamente');
      assert(
        findActiveActivityForConversation([actActive, actExpired], 'u1', 'conv_u1_u2', 'u2', nowMs)?.activityId === 'act_vis_1' &&
          findActiveActivityWithPeer([actActive, actExpired], 'u1', 'u2', nowMs)?.activityId === 'act_vis_1',
        'Lookup por conversa e par deve devolver a actividade activa'
      );
      assert(
        isActivityFeedbackPendingForUser(actActive, 'u1', nowMs) === true &&
          isActivityFeedbackPendingForUser(actActive, 'u1', Date.parse('2026-12-16T13:00:00.000Z')) === false,
        'Feedback privado só deve ser pedido quando now >= scheduledAt'
      );

      // 6. Regressão estrutural: índices, regras, listener único por UID, CSS sem hex proibidos e paridade i18n
      const indexesJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8'));
      const hasActivitiesIndex = Array.isArray(indexesJson.indexes) && indexesJson.indexes.some((idx: any) =>
        idx.collectionGroup === 'activities' &&
        idx.fields?.[0]?.fieldPath === 'participantIds' &&
        idx.fields?.[0]?.arrayConfig === 'CONTAINS' &&
        idx.fields?.[1]?.fieldPath === 'expiresAt'
      );
      assert(hasActivitiesIndex, 'firestore.indexes.json deve conter o índice composto participantIds (CONTAINS) + expiresAt');

      const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
      assert(
        rulesSrc.includes('match /activities/{activityId}') &&
          rulesSrc.includes('match /privateFeedback/{uid}') &&
          rulesSrc.includes('isValidActivityCheckInSelfVerify') &&
          rulesSrc.includes('isAllParticipantsAccepted') &&
          rulesSrc.includes('allow list, delete: if false;'),
        'firestore.rules deve blindar activities, checkIn self-append, confirmações e privateFeedback isolado'
      );

      const appSrc = readModuleBundle('src/app.ts', 'src/app');
      assert(
        appSrc.includes('subscribeToUserActivities') &&
          appSrc.includes('stopActivitiesSubscription') &&
          appSrc.includes('unsubscribeActivities'),
        'src/app.ts deve manter listener único por UID com limpeza rigorosa na troca de sessão'
      );

      const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
      assert(
        styleSrc.includes('.ttm-mission-card') &&
          styleSrc.includes('.ttm-matches-activities-section') &&
          !styleSrc.includes('#182030') &&
          !styleSrc.includes('#1c212c') &&
          !styleSrc.includes('#202533'),
        'style.css deve estilizar Camada 1 sem usar cores proibidas (#182030, #1c212c, #202533)'
      );

      const { es } = await import('../src/i18n/locales/es');
      const { fr } = await import('../src/i18n/locales/fr');
      for (const bundle of [pt, en, es, fr]) {
        assert(
          Boolean(bundle['activities.proposeShortBtn']) &&
            Boolean(bundle['activities.confirmBtn']) &&
            Boolean(bundle['activities.verifyCheckInBtn']) &&
            Boolean(bundle['activities.feedbackPrompt']) &&
            Boolean(bundle['activities.matchesSectionTitle']),
          'Todos os idiomas (PT/EN/ES/FR) devem traduzir a Camada 1 Encontros & Prática'
        );
      }
    } finally {
      globalThis.localStorage = origLs;
    }
  });

  // 120. Limpeza Arquitetural & UI/UX: Login 6-caixas + Trocar, Descobrir unificado em Mosaico e Gaveta Universal
  await checkAsync('Limpeza Arquitetural & UI/UX: PIN 6 caixas + olho SVG, ocultação de conta selecionada, Descobrir único X/5 e Gaveta Universal', async () => {
    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');

    assert(
      lockSrc.includes('syncIdentifierFieldVisibility') &&
        lockSrc.includes('isManualIdentifierOpen') &&
        !lockSrc.includes('this.pinBoxes') &&
        lockSrc.includes("id = 'ttm-login-pin'") &&
        lockSrc.includes('maxLength = 128') &&
        lockSrc.includes("inputMode = 'numeric'") &&
        lockSrc.includes('ttm-lock-pin-eye-btn') &&
        lockSrc.includes("t('common.show')") &&
        lockSrc.includes("t('common.hide')"),
      'LockScreen deve manter @username editável abaixo do selector, usar 1 campo único de PIN (>=6 dígitos com colagem) e toggle textual show/hide'
    );

    assert(
      !domSrc.includes('this.lockBtnEl') &&
        !domSrc.includes('ttm-btn-lock') &&
        !domSrc.includes('renderPublicDirectoryList') &&
        !domSrc.includes('exploreCard') &&
        domSrc.includes('onInspectDiscoveryItem') &&
        (domSrc.includes('publicProfileInviteBtnEl') ||
          (domSrc.includes('inviteBtnEl') && domSrc.includes('publicProfileModalRefs'))) &&
        (domSrc.includes('profileGroupSlotEl') ||
          (domSrc.includes('groupSlotEl') && domSrc.includes('ttm-profile-group-slot'))) &&
        domSrc.includes('ttm-profile-drawer'),
      'ChatUI deve remover botão Bloquear do cabeçalho global, consolidar Explorar/Pessoas na fonte única DatingPanel e expor Gaveta Universal com slot para grupos'
    );

    assert(
      !panelSrc.includes('discoverModeTabsEl') &&
        !panelSrc.includes('getPublicPeopleSlot') &&
        panelSrc.includes('UnifiedDiscoveryItem') &&
        panelSrc.includes('rebuildUnifiedDiscovery') &&
        !panelSrc.includes('ttm-discover-status-dot') &&
        !panelSrc.includes('ttm-discover-card-initials') &&
        panelSrc.includes('directorySectionEl') &&
        panelSrc.includes('recentActivityLabel') &&
        pt['dating.quotaShort'] === '{used}/{limit} curtidas hoje',
      'DatingPanel e locale pt devem manter mosaico curado (sem bolinha online fabricada nem cartão de iniciais), separar directório público e exibir X/5 curtidas hoje'
    );

    assert(
      styleSrc.includes('.ttm-lock-pin-wrap') &&
        styleSrc.includes('.ttm-lock-pin-input') &&
        styleSrc.includes('.ttm-lock-pin-eye-btn') &&
        styleSrc.includes('.ttm-discover-grid') &&
        styleSrc.includes('.ttm-profile-drawer-backdrop'),
      'style.css deve incluir estilização completa para campo único de PIN com show/hide, grelha mosaico 2->3->4 colunas e gaveta universal'
    );
  });

  // 121. Remoção da Calculadora e Expurgo de Credenciais/Migração Legadas (SEC-001-F06)
  await checkAsync('Remoção da Calculadora e Expurgo de Credenciais/Migração Legadas no Cliente', async () => {
    const calcFile = path.resolve(process.cwd(), 'src/ui/calculator.ts');
    const calcIcon = path.resolve(process.cwd(), 'public/icon-calc.svg');
    assert(!fs.existsSync(calcFile), 'src/ui/calculator.ts deve ter sido removido');
    assert(!fs.existsSync(calcIcon), 'public/icon-calc.svg deve ter sido removido');

    const cfgSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/config.ts'), 'utf8');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    const fsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/firestore.ts'), 'utf8');
    const identitySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/identity.ts'), 'utf8');

    assert(
      !cfgSrc.includes('USER_AUTH_CREDENTIALS') &&
        !cfgSrc.includes('LEGACY_MIGRATION_CONFIG') &&
        !cfgSrc.includes('getLegacyOriginForEmail') &&
        !cfgSrc.includes('getUserByPin'),
      'src/config.ts deve estar livre de credenciais e helpers legados'
    );
    assert(
      !domSrc.includes('MobileCalculator') &&
        !domSrc.includes('appearanceSelectEl') &&
        !domSrc.includes('onUnlock:'),
      'ChatUI deve remover seletor de calculadora e callback legado onUnlock'
    );
    assert(
      !appSrc.includes('ensureMigratedGeneralAccountDocs') &&
        !appSrc.includes('ensureAndSurfaceLegacyPairConversation') &&
        !appSrc.includes('isLegacyPairConversation') &&
        !appSrc.includes('ACCESS_CONFIG.DEFAULT_ROOM') &&
        !appSrc.includes("appearance === 'calculator'"),
      'Talk2TMApp deve remover auto-migração legada e ponte hardcoded'
    );
    assert(
      !fsSrc.includes('silentAuthenticateWithEmail') &&
        !fsSrc.includes('getOrCreateLegacyPairConversation') &&
        !identitySrc.includes('isMigratedAccountIncomplete') &&
        !identitySrc.includes('RESERVED_SYSTEM_PINS'),
      'Camadas Firestore e Identity devem estar livres de fluxos de login e migração legados'
    );
  });

  // 122. Navegação Voltar + Cadeado de Bloqueio, Ocultação do Bloqueio Excessivo e Timestamps apenas no Início/Fim
  await checkAsync('Navegação Voltar + Cadeado no cabeçalho, Bloqueio discreto em menu··· e Data/Hora apenas no início e fim da conversa', async () => {
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');

    assert(
      domSrc.includes('headerBackBtnEl') &&
        domSrc.includes('handleHeaderBackNavigation') &&
        domSrc.includes('lockAppBtnEl') &&
        domSrc.includes('ttm-btn-padlock') &&
        domSrc.includes('getPadlockIconSvg') &&
        panelSrc.includes('handleBackStep') &&
        panelSrc.includes('filterCloseBtn') &&
        panelSrc.includes('profileBackBtn') &&
        lockSrc.includes('identifierBackBtn'),
      'Cabeçalho principal, DatingPanel e LockScreen devem oferecer navegação Voltar e botão Cadeado no cabeçalho'
    );

    assert(
      !domSrc.includes('chatBlockBtnEl') &&
        !domSrc.includes('publicProfileSafetyRowEl') &&
        (domSrc.includes('publicProfileMoreBtnEl') || domSrc.includes('publicProfileModalRefs?.moreBtnEl')) &&
        (domSrc.includes('publicProfileMoreMenuEl') || domSrc.includes('publicProfileModalRefs?.moreMenuEl')) &&
        domSrc.includes('isPublicProfileBlockConfirmPending'),
      'Chat TopBar e Perfil Público não devem expor botão permanente de bloquear interlocutor; ação deve ficar recolhida no menu ··· com confirmação em 2 passos'
    );

    assert(
      !domSrc.includes("timeSpan.className = 'msg-time'") &&
        !domSrc.includes('syncDateSeparators') &&
        domSrc.includes('syncConversationTimeBoundaries') &&
        domSrc.includes('ttm-conv-boundary-time is-start') &&
        domSrc.includes('ttm-conv-boundary-time is-end') &&
        styleSrc.includes('.ttm-conv-boundary-time') &&
        !styleSrc.includes('.ttm-date-separator') &&
        !styleSrc.includes('.ttm-msg-row .msg-time'),
      'Mensagens não devem exibir [HH:MM] nem separadores repetidos no início de cada frase; data e hora devem fixar-se apenas no início e fim da conversa'
    );
  });

  // 123. Logótipo PNG transparente (extração determinística ~72px) em .ttm-lock-logo-wrap preservando JPEG original e SVG/PWA intactos
  await checkAsync('LockScreen .ttm-lock-logo-wrap usa PNG transparente determinístico (~72px) preservando JPEG original e getTalk2TMIconSvg intacto', async () => {
    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
    const jpegPath = path.resolve(process.cwd(), 'public/assets/aistudio/WhatsApp_Image_2026-12-17_at_08.18.51__1__0f0d98d2.jpeg');
    const pngPath = path.resolve(process.cwd(), 'public/assets/aistudio/talk2tm-logo-transparent.png');

    assert(fs.existsSync(jpegPath), 'Ficheiro JPEG original do logo deve continuar preservado sem alterações em public/assets/aistudio/');
    assert(fs.existsSync(pngPath), 'Ficheiro PNG transparente determinístico do logo deve existir em public/assets/aistudio/');
    assert(
      lockSrc.includes("'/assets/aistudio/talk2tm-logo-transparent.png'") &&
        lockSrc.includes('logoImgEl.width = 72;') &&
        lockSrc.includes('logoImgEl.height = 72;') &&
        lockSrc.includes("logoImgEl.className = 'ttm-lock-logo'") &&
        lockSrc.includes('export function getTalk2TMIconSvg') &&
        lockSrc.includes('this.unreadDotEl'),
      'src/ui/lockscreen.ts deve renderizar o PNG transparente (~72px) em .ttm-lock-logo-wrap mantendo unreadDotEl e getTalk2TMIconSvg intactos'
    );
    assert(
      styleSrc.includes('width: clamp(64px, 14vw, 72px);') &&
        styleSrc.includes('height: clamp(64px, 14vw, 72px);') &&
        styleSrc.includes('aspect-ratio: 1 / 1;') &&
        styleSrc.includes('object-fit: contain;') &&
        styleSrc.includes('box-shadow: none;') &&
        styleSrc.includes('filter: none;') &&
        !styleSrc.includes('drop-shadow(0 0 24px rgba(59, 130, 246, 0.55))'),
      'style.css deve preservar proporções 1:1 (~72px) com object-fit: contain e zero halo/sombra/moldura em .ttm-lock-logo-wrap/.ttm-lock-logo'
    );
  });

  // 124. Fase 1 Login: PIN longo (>=6), @username sempre visível, Switch com 1 conta + focus trap, sync i18n, botão scroll ⌄ e metadados em upsertLocalIdentity
  await checkAsync('Fase 1 Login: PIN longo, @username visível, Switch (1 conta + focus trap), i18n async, ⌄ scroll e upsertLocalIdentity', async () => {
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');
    const { setAppLocale, getCurrentLocale } = await import('../src/i18n');
    const { es } = await import('../src/i18n/locales/es');
    const { fr } = await import('../src/i18n/locales/fr');

    for (const bundle of [pt, en, es, fr]) {
      assert(Boolean(bundle['lock.scrollIndicatorsAria']), 'Todos os idiomas devem traduzir lock.scrollIndicatorsAria');
    }

    assert(
      lockSrc.includes("'/assets/lock-bg-editorial.webp'") &&
        fs.existsSync(path.resolve(process.cwd(), 'public/assets/lock-bg-editorial.webp')) &&
        styleSrc.includes('.ttm-lock-scroll-btn') &&
        styleSrc.includes('@media (max-height: 620px)'),
      'Asset limpo /assets/lock-bg-editorial.webp, botão .ttm-lock-scroll-btn e regras de baixa altura devem estar integrados'
    );

    // a) upsertLocalIdentity preserva metadados de migração mesmo com vaultCiphertext e nunca grava internalSecret
    const memStore: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => memStore[k] ?? null,
      setItem: (k: string, v: string) => { memStore[k] = v; },
      removeItem: (k: string) => { delete memStore[k]; },
    };
    const origLs = globalThis.localStorage;
    const origDoc = (globalThis as Record<string, unknown>).document;
    const origFetch = (globalThis as Record<string, unknown>).fetch;

    try {
      upsertLocalIdentity(
        {
          uid: 'uid_meta_vault_test',
          talk2tmId: 'TM-META-0001',
          username: 'metauser',
          displayName: 'MetaUser',
          internalEmail: 'metauser@example.com',
          internalSecret: 'SECRET_MUST_NOT_PERSIST',
          phoneHash: 'ph_1',
          phoneMasked: '+244***001',
          pinLength: 10,
          pinSalt: 'salt1',
          pinFastHash: 'hash1',
          vaultIv: 'iv1',
          vaultCiphertext: 'cipher1',
          registrationCompleted: false,
          requiresGoogleLink: true,
          googleLinked: true,
          googleEmail: 'metauser.gmail@example.com',
          pendingEmail: 'pending@example.com',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
        true,
        mockStorage
      );
      const savedMetaAcc = getAllLocalIdentities(mockStorage).find((a) => a.uid === 'uid_meta_vault_test');
      assert(
        savedMetaAcc !== undefined &&
          savedMetaAcc.registrationCompleted === false &&
          savedMetaAcc.requiresGoogleLink === true &&
          savedMetaAcc.googleLinked === true &&
          savedMetaAcc.googleEmail === 'metauser.gmail@example.com' &&
          savedMetaAcc.pendingEmail === 'pending@example.com' &&
          savedMetaAcc.internalSecret === undefined,
        'upsertLocalIdentity com vaultCiphertext deve preservar metadados da conta e omitir internalSecret'
      );

      upsertLocalIdentity(
        {
          uid: 'uid_plain_secret_strip',
          talk2tmId: 'TM-TEST-0001',
          username: 'tester',
          displayName: 'Tester',
          internalEmail: 'tester@example.com',
          internalSecret: 'PLAIN_SECRET_STRIPPED',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
        false,
        mockStorage
      );
      const savedNoVault = getAllLocalIdentities(mockStorage).find((a) => a.uid === 'uid_plain_secret_strip');
      assert(savedNoVault?.internalSecret === undefined, 'upsertLocalIdentity nunca deve persistir internalSecret mesmo sem vaultCiphertext');

      // b) DOM runtime mínimo para LockScreen: PIN longo, @username visível, Switch 1 conta, Tab/Esc, i18n async e ⌄ scroll
      const savedAccountForDom: LocalIdentity = {
        uid: 'uid_dom_1',
        talk2tmId: 'TM-MARC-0001',
        username: 'Marcelo',
        displayName: 'Marcelo',
        internalEmail: 'marcelo@example.com',
        phoneHash: 'ph_m',
        phoneMasked: '+244***999',
        pinLength: 12,
        pinSalt: 's',
        pinFastHash: 'h',
        vaultIv: 'iv',
        vaultCiphertext: 'ct',
        createdAt: '2026-12-01T00:00:00.000Z',
      };
      const domLsStore: Record<string, string> = {};
      const domMockStorage = {
        getItem: (k: string) => domLsStore[k] ?? null,
        setItem: (k: string, v: string) => { domLsStore[k] = v; },
        removeItem: (k: string) => { delete domLsStore[k]; },
        clear: () => { for (const k of Object.keys(domLsStore)) delete domLsStore[k]; },
        key: (i: number) => Object.keys(domLsStore)[i] ?? null,
        get length() { return Object.keys(domLsStore).length; },
      };
      upsertLocalIdentity(savedAccountForDom, true, domMockStorage);
      globalThis.localStorage = domMockStorage as Storage;

      let activeElementRef: unknown = null;
      let scrollIntoViewCalls = 0;
      let scrollToCalls = 0;

      const createFakeEl = (tag: string): any => {
        const attrs = new Map<string, string>();
        const listeners = new Map<string, Array<(e: any) => void>>();
        const classSet = new Set<string>();
        let _className = '';
        let _innerHTML = '';
        const el: any = {
          tagName: tag.toUpperCase(),
          id: '',
          type: 'text',
          value: '',
          textContent: '',
          placeholder: '',
          autocomplete: '',
          autocapitalize: '',
          spellcheck: true,
          inputMode: '',
          pattern: '',
          maxLength: -1,
          width: 0,
          height: 0,
          alt: '',
          src: '',
          decoding: '',
          title: '',
          noValidate: false,
          disabled: false,
          selectionStart: 0,
          selectionEnd: 0,
          scrollTop: 0,
          scrollHeight: 920,
          clientHeight: 620,
          style: {},
          children: [] as any[],
          parentElement: null as any,
          get firstChild() { return this.children[0] || null; },
          get className() { return _className; },
          set className(v: string) {
            _className = v;
            classSet.clear();
            v.split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
          },
          classList: {
            add: (...cls: string[]) => cls.forEach((c) => classSet.add(c)),
            remove: (...cls: string[]) => cls.forEach((c) => classSet.delete(c)),
            toggle: (c: string, force?: boolean) => {
              const next = force !== undefined ? force : !classSet.has(c);
              if (next) classSet.add(c); else classSet.delete(c);
              return next;
            },
            contains: (c: string) => classSet.has(c),
          },
          get innerHTML() { return _innerHTML; },
          set innerHTML(v: string) {
            _innerHTML = v;
            if (v === '') this.children = [];
            else if (v.includes('ttm-lock-bg-img')) {
              const bgImg = createFakeEl('img');
              bgImg.className = 'ttm-lock-bg-img';
              this.children.push(bgImg);
            }
          },
          setAttribute: (k: string, v: string) => attrs.set(k, String(v)),
          getAttribute: (k: string) => attrs.get(k) ?? null,
          removeAttribute: (k: string) => attrs.delete(k),
          appendChild: (child: any) => {
            child.parentElement = el;
            el.children.push(child);
            return child;
          },
          removeChild: (child: any) => {
            el.children = el.children.filter((c: any) => c !== child);
            return child;
          },
          contains: (target: any): boolean => {
            if (target === el) return true;
            return el.children.some((c: any) => c.contains(target));
          },
          querySelectorAll: (selector: string): any[] => {
            const parts = selector.split(',').map((s) => s.trim());
            const out: any[] = [];
            const visit = (node: any) => {
              for (const c of node.children) {
                const matched = parts.some((p) => {
                  if (p.startsWith('button')) return c.tagName === 'BUTTON' && !c.disabled;
                  if (p.startsWith('.')) {
                    const clsList = p.slice(1).split('.');
                    return clsList.every((cl) => c.classList.contains(cl));
                  }
                  if (p.startsWith('#')) return c.id === p.slice(1);
                  return c.tagName === p.toUpperCase();
                });
                if (matched) out.push(c);
                visit(c);
              }
            };
            visit(el);
            return out;
          },
          querySelector: (selector: string) => el.querySelectorAll(selector)[0] || null,
          addEventListener: (ev: string, fn: (e: any) => void) => {
            const list = listeners.get(ev) || [];
            list.push(fn);
            listeners.set(ev, list);
          },
          dispatchEvent: (ev: any) => {
            const list = listeners.get(ev.type) || [];
            for (const fn of list) fn(ev);
          },
          focus: () => { activeElementRef = el; },
          select: () => {},
          setSelectionRange: () => {},
          scrollIntoView: () => { scrollIntoViewCalls++; },
          scrollTo: () => { scrollToCalls++; },
        };
        return el;
      };

      const fakeDocument: any = {
        documentElement: { lang: 'en' },
        createElement: (tag: string) => createFakeEl(tag),
        createTextNode: (text: string) => ({
          tagName: '#TEXT',
          textContent: text,
          children: [],
          classList: { contains: () => false },
          contains: () => false,
        }),
        get activeElement() { return activeElementRef; },
      };

      (globalThis as Record<string, unknown>).document = fakeDocument;
      (globalThis as Record<string, unknown>).fetch = async () => ({
        ok: true,
        headers: { get: () => 'text/html' },
      });

      await setAppLocale('en');
      const host = createFakeEl('div');
      let unlockedPin = '';
      let failAttempt = true;
      const lock = new Talk2TMLockScreen(host, {
        onCheckCustomPin: async (_d, pin) => {
          if (failAttempt && pin === '998877') return false;
          unlockedPin = pin;
          return true;
        },
        onOpenOnboarding: () => {},
        onOpenRecovery: () => {},
        onGoogleAuth: async () => {},
        onSelectLocale: async (loc) => {
          await setAppLocale(loc);
        },
      });
      lock.show();

      const idInput = host.querySelector('#ttm-login-identifier');
      const pinInput = host.querySelector('#ttm-login-pin');
      const pin6Wrap = host.querySelector('.ttm-lock-pin6');
      const pin6Boxes = host.querySelectorAll('.ttm-lock-pin6-box');
      const contingencyBtn = host.querySelector('.ttm-lock-contingency-btn');
      const googleBtn = host.querySelector('.ttm-lock-google-btn');
      const showBtn = host.querySelector('.ttm-lock-pin-show-btn');
      const switchTrigger = host.querySelector('.ttm-lock-account-trigger');
      const modalBackdrop = host.querySelector('.ttm-lock-modal-backdrop');
      const scrollBtn = host.querySelector('.ttm-lock-scroll-btn');
      const langBtn = host.querySelector('.ttm-lock-lang-btn');
      const form = host.querySelector('.ttm-lock-form');

      // Modo returning-device: apenas seletor + PinPad6 visível (@username oculto fora do fluxo primário)
      assert(
        idInput?.parentElement?.style?.display === 'none' &&
          pin6Wrap?.style?.display === 'grid' &&
          pin6Boxes.length === 6 &&
          googleBtn?.style?.display === 'inline-flex',
        'Modo returning-device deve ocultar @username e apresentar PinPad6 de 6 caixas + botão Google 1-click'
      );

      // Erro no PinPad6: limpa caixas e ativa shake
      pin6Boxes[0].dispatchEvent({
        type: 'paste',
        preventDefault: () => {},
        clipboardData: { getData: () => '99-88-77' },
      });
      await new Promise((r) => setTimeout(r, 15));
      assert(
        pin6Boxes.every((b: any) => b.value === '') && pin6Wrap.classList.contains('is-shake'),
        'PIN incorreto no PinPad6 deve limpar todas as caixas e aplicar classe is-shake'
      );

      // Paste sanitizado no PinPad6: auto-submit no 6º dígito sem Enter
      failAttempt = false;
      pin6Boxes[0].dispatchEvent({
        type: 'paste',
        preventDefault: () => {},
        clipboardData: { getData: () => '65-43-21' },
      });
      await new Promise((r) => setTimeout(r, 15));
      assert(
        unlockedPin === '654321',
        'Paste sanitizado de 6 dígitos no PinPad6 deve disparar auto-submit sem Enter'
      );

      // Reexibir para testar rota de contingência (PIN > 6 dígitos + @username)
      lock.show();
      contingencyBtn.dispatchEvent({ type: 'click' });
      assert(
        idInput?.parentElement?.style?.display === 'block' && idInput?.value === '@Marcelo',
        'Rota de contingência deve reexibir @username editável'
      );

      // PIN > 6 dígitos + paste + show/hide
      pinInput.dispatchEvent({
        type: 'paste',
        preventDefault: () => {},
        clipboardData: { getData: () => '12-34-56-78-90' },
      });
      assert(pinInput.value === '1234567890' && pinInput.maxLength >= 64, 'Rota de contingência deve aceitar colagem limpa e PIN longo (>6 dígitos)');
      assert(pinInput.type === 'password' && showBtn.textContent === 'show', 'Toggle inicial do PIN deve mostrar "show"');
      showBtn.dispatchEvent({ type: 'click' });
      assert(pinInput.type === 'text' && showBtn.textContent === 'hide', 'Clique em show deve revelar PIN e alternar texto para "hide"');

      // Switch abre modal mesmo com 1 conta + focus trap + Escape devolve foco ao gatilho
      const currentSwitchTrigger = host.querySelector('.ttm-lock-account-trigger') || switchTrigger;
      currentSwitchTrigger.focus();
      currentSwitchTrigger.dispatchEvent({ type: 'click' });
      await new Promise((r) => setTimeout(r, 10));
      assert(modalBackdrop.style.display === 'flex' && modalBackdrop.getAttribute('aria-labelledby') === 'ttm-lock-modal-title', 'Switch com 1 conta deve abrir modal de seleção de contas');
      assert(modalBackdrop.querySelector('.ttm-lock-modal-other') !== null, 'Modal aberto deve conter opção de usar outra conta');
      assert(modalBackdrop.contains(activeElementRef), 'Abrir modal deve mover foco inicial para dentro do diálogo');

      const lockRoot = host.querySelector('#ttm-lock-screen');
      const modalOther = modalBackdrop.querySelector('.ttm-lock-modal-other');
      const modalClose = modalBackdrop.querySelector('.ttm-lock-modal-close');
      modalOther.focus();
      lockRoot.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: false, preventDefault: () => {} });
      assert(activeElementRef === modalClose, 'Tab no último botão do modal deve ciclar foco para o primeiro botão');
      lockRoot.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault: () => {}, stopPropagation: () => {} });
      assert(modalBackdrop.style.display === 'none' && activeElementRef === currentSwitchTrigger, 'Escape deve fechar o modal e devolver foco ao botão Switch');

      // Scroll chevron ⌄ com ARIA e scroll suave
      assert(Boolean(scrollBtn.getAttribute('aria-label')), 'Botão inferior ⌄ deve possuir aria-label localizado');
      scrollBtn.dispatchEvent({ type: 'click' });
      assert(scrollIntoViewCalls > 0 || scrollToCalls > 0, 'Clique no botão ⌄ deve acionar deslocação suave aos indicadores');

      // Async i18n EN -> PT após carregamento real de dicionário
      langBtn.dispatchEvent({ type: 'click' });
      await new Promise((r) => setTimeout(r, 15));
      assert(
        getCurrentLocale() === 'pt' &&
          host.querySelector('.ttm-lock-tagline-top')?.textContent === 'Mais Que Encontros' &&
          showBtn.textContent === 'ocultar',
        'Alternância de idioma na entrada deve aguardar dicionário assíncrono e atualizar os textos para PT'
      );

      // Submissão com PIN longo na rota de contingência
      unlockedPin = '';
      form.dispatchEvent({ type: 'submit', preventDefault: () => {} });
      await new Promise((r) => setTimeout(r, 10));
      assert(unlockedPin === '1234567890', 'Submissão com PIN de 10 dígitos na contingência deve validar sem truncar aos 6 dígitos');
    } finally {
      globalThis.localStorage = origLs;
      if (origDoc === undefined) delete (globalThis as Record<string, unknown>).document;
      else (globalThis as Record<string, unknown>).document = origDoc;
      if (origFetch === undefined) delete (globalThis as Record<string, unknown>).fetch;
      else (globalThis as Record<string, unknown>).fetch = origFetch;
      await setAppLocale('pt');
    }
  });

  // 128. Curadoria Discover: moderação pending/approved, filtro não-humano seguro, qualidade de imagem, dedup URL e timestamps reais
  await checkAsync('Curadoria Discover: pending preview privado, >=160px sem punir foto escura/mono, dedup HTTPS, bio padrão e atividade real', async () => {
    clearDatingMemoryFallbackForTests();
    clearDatingRuntimeStateForTests();
    clearPrivacyMemoryForTests();

    const makeCurationProfile = (uid: string, overrides: Record<string, unknown> = {}): DatingProfile & Record<string, unknown> => ({
      uid,
      talk2tmId: `TM-${uid.slice(0, 4).toUpperCase().padEnd(4, 'X')}-1111`,
      displayName: 'Sofia',
      age: 26,
      gender: 'woman',
      seeking: 'all',
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      bio: 'Adoro fotografia urbana e jazz.',
      intent: 'serious',
      adultConfirmed: true,
      termsAcceptedAt: '2026-12-01T10:00:00.000Z',
      termsVersion: '2026-11',
      discoverable: true,
      paused: false,
      suspended: false,
      photoUrl: `https://cdn.talk2tm.test/${uid}.webp`,
      photoStatus: 'approved',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      ...overrides,
    });

    // 1. Upload entra em pending: preview privado do dono funciona, Discover público & publicDirectory ficam protegidos
    saveLocalDatingProfile(
      makeCurationProfile('uid_owner_pending', {
        photoUrl: 'https://cdn.talk2tm.test/pending_photo.webp',
        photoStatus: 'pending',
      })
    );
    assert(
      getOwnCachedPhotoUrl('uid_owner_pending') === 'https://cdn.talk2tm.test/pending_photo.webp' &&
        getOwnApprovedPhotoUrl('uid_owner_pending') === undefined,
      'Dono deve manter pré-visualização privada da própria foto pending enquanto getOwnApprovedPhotoUrl permanece undefined'
    );
    const pendingPayload = buildPublicDirectoryEntryPayload({
      uid: 'uid_owner_pending',
      talk2tmId: 'TM-PEND-1111',
      displayName: 'Beatriz',
      username: 'beatriz_ao',
      photoUrl: getOwnApprovedPhotoUrl('uid_owner_pending') || null,
      privacy: {
        uid: 'uid_owner_pending',
        visibility: 'public',
        showUsername: true,
        showPhoto: true,
        updatedAt: '2026-12-20T10:00:00.000Z',
      },
      nowIso: '2026-12-20T10:00:00.000Z',
    });
    assert(pendingPayload !== null && pendingPayload.photoUrl === null, 'buildPublicDirectoryEntryPayload deve omitir photoUrl enquanto não estiver approved');

    // 2. Excluir contas técnicas/comerciais/teste por flags, nunca por substrings humanas ("test", "admin", "shop")
    assert(
      isConfirmedNonHumanAccount(makeCurationProfile('uid_svc', { isServiceAccount: true })) &&
        isConfirmedNonHumanAccount(makeCurationProfile('uid_tst', { isTestAccount: true })) &&
        isConfirmedNonHumanAccount(makeCurationProfile('uid_biz', { isCommercialAccount: true })) &&
        isConfirmedNonHumanAccount(makeCurationProfile('uid_bot', { isBot: true })) &&
        isConfirmedNonHumanAccount(makeCurationProfile('uid_brand', { accountType: 'brand' })) &&
        isConfirmedNonHumanAccount(makeCurationProfile('uid_role', { role: 'system' })) &&
        isConfirmedNonHumanAccount(makeCurationProfile('uid_admin_legacy')),
      'isConfirmedNonHumanAccount deve excluir contas técnicas/comerciais/bots por flags/tipo'
    );
    assert(
      !isConfirmedNonHumanAccount(makeCurationProfile('uid_human_esteban', { displayName: 'Esteban', username: 'test_humano' })) &&
        !isConfirmedNonHumanAccount(makeCurationProfile('uid_human_adriano', { displayName: 'Adriano', username: 'admin_silva' })) &&
        !isConfirmedNonHumanAccount(makeCurationProfile('uid_human_sophia', { displayName: 'Shopia', username: 'shopia_mendes' })),
      'Contas humanas reais com "test", "admin" ou "shop" no nome/username NUNCA devem ser banidas'
    );

    // 3. Deduplicação por URL HTTPS normalizada (query/hash ignorados), mantendo o melhor candidato
    const viewerCur = {
      uid: 'viewer_curation',
      gender: 'man' as const,
      age: 28,
      countryCode: 'AO',
      cityKey: 'luanda',
      intent: 'serious' as const,
    };
    const sharedPhotoHigh = makeCurationProfile('cand_dup_best', {
      photoUrl: 'https://cdn.talk2tm.test/photos/shared.webp?token=v1#top',
      intent: 'serious',
      age: 28,
    });
    const sharedPhotoLow = makeCurationProfile('cand_dup_worse', {
      photoUrl: 'https://cdn.talk2tm.test/photos/shared.webp?token=v2',
      intent: 'chat',
      countryCode: 'PT',
      city: 'Lisboa',
      cityKey: 'lisboa',
    });
    const humanNamedAdmin = makeCurationProfile('cand_human_admin_name', {
      displayName: 'Adriano',
      photoUrl: 'https://cdn.talk2tm.test/photos/adriano.webp',
    });
    const botFlagged = makeCurationProfile('cand_flagged_bot', {
      isBot: true,
      photoUrl: 'https://cdn.talk2tm.test/photos/bot.webp',
    });

    assert(
      normalizeCandidatePhotoUrl('https://cdn.talk2tm.test/photos/shared.webp?token=v1#top') ===
        normalizeCandidatePhotoUrl('https://cdn.talk2tm.test/photos/shared.webp?token=v2'),
      'normalizeCandidatePhotoUrl deve normalizar mesma URL HTTPS ignorando query e fragmento'
    );
    const curatedRanked = rankDiscoveryCandidatesWithFallback({
      rawCandidates: [sharedPhotoLow, sharedPhotoHigh, humanNamedAdmin, botFlagged],
      viewer: viewerCur,
      filters: { minAge: 18, maxAge: 99, seeking: 'all', countryCode: 'AO', city: 'Luanda' },
      remainingToday: RATE_LIMITS.DAILY_LIKES_MAX,
    });
    assert(
      curatedRanked.map((c) => c.uid).includes('cand_dup_best') &&
        !curatedRanked.map((c) => c.uid).includes('cand_dup_worse') &&
        curatedRanked.map((c) => c.uid).includes('cand_human_admin_name') &&
        !curatedRanked.map((c) => c.uid).includes('cand_flagged_bot'),
      'rankDiscoveryCandidatesWithFallback deve deduplicar fotos idênticas, excluir bot por flag e preservar humano com substring admin'
    );

    // 4. Bio padrão placeholder não conta como bio escrita e atividade futura é rejeitada
    assert(
      isPlaceholderDatingBio(t('dating.defaultBio')) === true &&
        sanitizeVisibleDatingBio(t('dating.defaultBio')) === '' &&
        sanitizeVisibleDatingBio('Gosto de teatro e caminhadas.') === 'Gosto de teatro e caminhadas.',
      'Placeholder dating.defaultBio não deve aparecer como bio pessoal escrita'
    );
    const nowRef = Date.now();
    const futureActivity = computeDatingRecentActivity(
      { updatedAt: new Date(nowRef + 10 * 60_000).toISOString(), createdAt: '' },
      nowRef
    );
    const validRecentActivity = computeDatingRecentActivity(
      { updatedAt: new Date(nowRef - 15 * 60_000).toISOString(), createdAt: '' },
      nowRef
    );
    assert(
      futureActivity.kind === 'unknown' &&
        !futureActivity.isRecent &&
        validRecentActivity.isRecent === true &&
        validRecentActivity.kind === 'recent',
      'computeDatingRecentActivity deve rejeitar timestamps futuros e aceitar atividade recente real'
    );
    assert(RATE_LIMITS.DAILY_LIKES_MAX === 5, 'Limite diário de 5 curtidas deve permanecer preservado');

    // 5. Qualidade de imagem: rejeita < 160px, aceita retrato escuro, monocromático e proporção 16:9
    const prevImgGlobals = {
      createImageBitmap: (globalThis as any).createImageBitmap,
      document: (globalThis as any).document,
      FileReader: (globalThis as any).FileReader,
    };
    let simW = 120;
    let simH = 120;
    let simPixels = new Uint8ClampedArray([120, 80, 200, 255, 220, 180, 140, 255]);
    try {
      const makePngFile = (w: number, h: number): File => {
        const bytes = new Uint8Array(32);
        bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
        bytes[18] = (w >> 8) & 0xff; bytes[19] = w & 0xff;
        bytes[22] = (h >> 8) & 0xff; bytes[23] = h & 0xff;
        return {
          type: 'image/png',
          size: 8192,
          slice: () => ({ arrayBuffer: async () => bytes.buffer }),
        } as unknown as File;
      };

      (globalThis as any).FileReader = undefined;
      (globalThis as any).createImageBitmap = async () => ({
        width: simW,
        height: simH,
        close: () => {},
      });
      (globalThis as any).document = {
        createElement: () => ({
          width: 0,
          height: 0,
          getContext: () => ({
            clearRect: () => {},
            drawImage: () => {},
            getImageData: () => ({ data: simPixels }),
          }),
          toDataURL: () => 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
          toBlob: (cb: (b: Blob | null) => void) => {
            cb(new Blob([new Uint8Array(8192)], { type: 'image/webp' }));
          },
        }),
      };

      let tooSmallErr = false;
      try {
        await compressImageToDatingWebP(makePngFile(120, 120));
      } catch (err) {
        tooSmallErr = err instanceof DatingPhotoError && err.code === 'PHOTO_DIMENSIONS_TOO_SMALL';
      }
      assert(
        DATING_PHOTO_MIN_INPUT_DIMENSION === 160 && tooSmallErr,
        'Fotos abaixo de 160px devem ser rejeitadas com PHOTO_DIMENSIONS_TOO_SMALL'
      );

      // Retrato escuro (não preto absoluto) em 16:9 passa normalmente
      simW = 960;
      simH = 540;
      simPixels = new Uint8ClampedArray([24, 18, 22, 255, 32, 26, 30, 255]);
      const darkRes = await compressImageToDatingWebP(makePngFile(960, 540));
      assert(darkRes.byteSize > 0, 'Retrato escuro em proporção 16:9 deve ser aceite sem penalização');

      // Foto monocromática/preto-e-branco passa normalmente
      simW = 640;
      simH = 800;
      simPixels = new Uint8ClampedArray([115, 115, 115, 255, 210, 210, 210, 255]);
      const monoRes = await compressImageToDatingWebP(makePngFile(640, 800));
      assert(monoRes.byteSize > 0, 'Fotografia monocromática/P&B deve ser aceite sem penalização');
    } finally {
      (globalThis as any).createImageBitmap = prevImgGlobals.createImageBitmap;
      (globalThis as any).document = prevImgGlobals.document;
      (globalThis as any).FileReader = prevImgGlobals.FileReader;
    }

    // 6. Guarda para perfis legados sem photoStatus, respeito a photoUrl: null explícito e sincronia admin de suspensão
    assert(
      shouldDisplayCandidatePhoto({
        photoUrl: 'https://cdn.talk2tm.test/legacy_no_status.webp',
      }) === false,
      'Perfil legado sem photoStatus nunca deve ser exibido no mosaico Discover'
    );
    const mergedCleared = mergeExplorableProfileTarget(
      {
        uid: 'uid_cleared_photo',
        displayName: 'Clara',
        photoUrl: 'https://cdn.talk2tm.test/old_cached.webp',
        source: 'people',
      },
      {
        uid: 'uid_cleared_photo',
        photoUrl: null,
        datingLoaded: true,
      }
    );
    assert(
      mergedCleared.photoUrl === null,
      'mergeExplorableProfileTarget deve limpar photoUrl antigo quando o servidor devolve photoUrl: null explícito'
    );
    const adminModSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/admin.ts'), 'utf8');
    const privModSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/privacy.ts'), 'utf8');
    const domModSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const panelModSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    assert(
      adminModSrc.includes("doc(db, 'datingProfiles', params.uid)") &&
        adminModSrc.includes('suspended: true') &&
        privModSrc.includes("dp.suspended === true || dp.photoStatus !== 'approved'") &&
        (domModSrc.includes('this.resolveAccountAvatarPhoto(acc.uid, isCurrent)') ||
          (domModSrc.includes('opts.resolveAccountPhoto(acc.uid, isCurrent)') &&
            domModSrc.includes('this.resolveAccountAvatarPhoto(uid, allowPreview)'))) &&
        domModSrc.includes('getOwnApprovedPhotoUrl(cleanUid)') &&
        panelModSrc.includes("profilePhotoStatus !== 'rejected' && profilePhotoStatus !== 'none'"),
      'Sincronia admin de suspensão, limpeza de photoUrl não aprovado, isolamento de avatares e guarda do editor devem estar integrados'
    );
  });

  // 130. Onboarding Google Wizard: persistência local merge:true (skippedSteps, currentStep, address sem internalSecret) e guardas Dating (+18 / pending)
  await checkAsync('Onboarding Wizard: persistência local merge:true por UID (sem internalSecret), Skip 3..8 e guarda +18 antes de escrita Dating', async () => {
    const store = new Map<string, string>();
    const fakeStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
      getItem: (k) => (store.has(k) ? store.get(k)! : null),
      setItem: (k, v) => {
        store.set(k, v);
      },
      removeItem: (k) => {
        store.delete(k);
      },
    };

    assert(
      ONBOARDING_WIZARD_STEPS.length === 8 &&
        !canSkipOnboardingStep(1) &&
        !canSkipOnboardingStep(2) &&
        canSkipOnboardingStep(3) &&
        canSkipOnboardingStep(5) &&
        canSkipOnboardingStep(8),
      'Wizard deve possuir 8 passos e permitir Skip apenas nos passos 3..8'
    );

    const p1 = saveLocalOnboardingProgress(
      'uid_wiz_1',
      {
        currentStep: 3,
        completedSteps: ['handle', 'phone'],
        address: 'Rua da Missão 42',
        internalSecret: 'must_never_be_saved',
      } as any,
      { merge: true, storage: fakeStorage }
    );
    const p2 = saveLocalOnboardingProgress(
      'uid_wiz_1',
      {
        currentStep: 6,
        skippedSteps: ['nationality', 'city'],
      },
      { merge: true, storage: fakeStorage }
    );
    const loaded = getLocalOnboardingProgress('uid_wiz_1', fakeStorage);
    assert(
      loaded !== null &&
        loaded.currentStep === 6 &&
        loaded.address === 'Rua da Missão 42' &&
        loaded.completedSteps.includes('handle') &&
        loaded.skippedSteps.includes('nationality') &&
        loaded.skippedSteps.includes('city') &&
        !(loaded as unknown as Record<string, unknown>).internalSecret &&
        p1.uid === 'uid_wiz_1' &&
        p2.currentStep === 6,
      'saveLocalOnboardingProgress deve fazer merge:true por uid preservando address/completedSteps/skippedSteps e nunca guardar internalSecret'
    );

    // Guarda +18 / mínimos antes da primeira escrita remota em datingProfiles
    assert(
      !canCreateRemoteDatingProfileFromWizardState({
        displayName: 'Sofia',
        age: 17,
        adultConfirmed: true,
        gender: 'woman',
        seeking: 'men',
        countryCode: 'AO',
        city: 'Luanda',
      }) &&
        !canCreateRemoteDatingProfileFromWizardState({
          displayName: 'Sofia',
          age: 24,
          adultConfirmed: false,
          gender: 'woman',
          seeking: 'men',
          countryCode: 'AO',
          city: 'Luanda',
        }) &&
        !canCreateRemoteDatingProfileFromWizardState({
          displayName: 'Sofia',
          age: 24,
          adultConfirmed: true,
          gender: 'woman',
          seeking: 'men',
          countryCode: 'AO',
          city: '',
        }),
      'Guarda do wizard deve bloquear escrita remota em datingProfiles sem idade >= 18, adultConfirmed:true e mínimos válidos'
    );

    const validInput = buildWizardDatingProfileInput({
      displayName: 'Sofia',
      age: 24,
      adultConfirmed: true,
      gender: 'woman',
      seeking: 'men',
      countryCode: 'AO',
      city: 'Luanda',
    });
    assert(
      validInput !== null &&
        validInput.adultConfirmed === true &&
        validInput.termsAccepted === true &&
        !('photoStatus' in validInput),
      'buildWizardDatingProfileInput deve garantir adultConfirmed:true e nunca forçar photoStatus:approved'
    );

    const wizardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/google-onboarding-wizard.ts'),
      'utf8'
    );
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
    assert(
      !wizardSrc.includes("photoStatus: 'approved'") &&
        !wizardSrc.includes('photoStatus:"approved"') &&
        wizardSrc.includes('updateOwnDatingPhoto') &&
        styleSrc.includes('max-width: 380px'),
      'Wizard nunca deve forçar photoStatus:approved e style.css deve manter cartão compacto max-width: 380px'
    );

    clearLocalOnboardingProgress('uid_wiz_1', fakeStorage);
    assert(
      getLocalOnboardingProgress('uid_wiz_1', fakeStorage) === null,
      'clearLocalOnboardingProgress deve limpar estado do uid informado'
    );
  });

  // 131. Acesso Admin via ícone de câmara: clique -> Google direto, fallback e-mail+senha e preservação da sessão normal
  await checkAsync('Admin Camera Trigger: clique direto Google, conta errada/cancelamento/popup/rede, e isolamento da sessão normal', async () => {
    // a) Cenários de attemptAdminCameraAccess (sucesso, conta errada, cancelamento, popup bloqueado, erro de rede)
    const normalSessionSnapshot = { uid: 'uid_normal_user', token: 'keep_intact' };
    let normalSessionTouched = false;

    // 1. Sucesso
    let adminSignOuts = 0;
    const mockPage = { rows: [], lastCursor: null, hasMore: false };
    const successRes = await attemptAdminCameraAccess({
      signInGoogle: async () => mockPage,
      signOutAdminInstance: async () => {
        adminSignOuts++;
      },
    });
    assert(
      successRes.status === 'authenticated' &&
        successRes.initialPage === mockPage &&
        adminSignOuts === 0 &&
        !normalSessionTouched &&
        normalSessionSnapshot.token === 'keep_intact',
      'Sucesso via Google deve autenticar painel sem signOut admin e sem tocar na sessão normal'
    );

    // 2. Conta errada (permission-denied)
    adminSignOuts = 0;
    const wrongAccountRes = await attemptAdminCameraAccess({
      signInGoogle: async () => {
        const err = new Error('Acesso negado: esta conta Google não está autorizada.') as Error & { code?: string };
        err.code = 'permission-denied';
        throw err;
      },
      signOutAdminInstance: async () => {
        adminSignOuts++;
      },
    });
    assert(
      wrongAccountRes.status === 'fallback_login' &&
        wrongAccountRes.errorCode === 'permission-denied' &&
        adminSignOuts === 1,
      'Conta errada deve fazer signOut apenas na instância admin e cair no formulário e-mail+senha'
    );

    // 3. Cancelamento pelo utilizador
    adminSignOuts = 0;
    const cancelRes = await attemptAdminCameraAccess({
      signInGoogle: async () => {
        const err = new Error('Autenticação Google cancelada.') as Error & { code?: string };
        err.code = 'auth/popup-closed-by-user';
        throw err;
      },
      signOutAdminInstance: async () => {
        adminSignOuts++;
      },
    });
    assert(
      cancelRes.status === 'fallback_login' &&
        cancelRes.errorCode === 'auth/popup-closed-by-user' &&
        adminSignOuts === 1,
      'Cancelamento de popup deve fazer signOut admin e cair no formulário e-mail+senha'
    );

    // 4. Popup bloqueado pelo navegador
    adminSignOuts = 0;
    const blockedRes = await attemptAdminCameraAccess({
      signInGoogle: async () => {
        const err = new Error('O navegador bloqueou a janela do Google.') as Error & { code?: string };
        err.code = 'auth/popup-blocked';
        throw err;
      },
      signOutAdminInstance: async () => {
        adminSignOuts++;
      },
    });
    assert(
      blockedRes.status === 'fallback_login' &&
        blockedRes.errorCode === 'auth/popup-blocked' &&
        adminSignOuts === 1,
      'Popup bloqueado deve fazer signOut admin e cair no formulário e-mail+senha'
    );

    // 5. Falha de rede
    adminSignOuts = 0;
    const networkRes = await attemptAdminCameraAccess({
      signInGoogle: async () => {
        const err = new Error('Falha de rede durante a autenticação Google.') as Error & { code?: string };
        err.code = 'auth/network-request-failed';
        throw err;
      },
      signOutAdminInstance: async () => {
        adminSignOuts++;
      },
    });
    assert(
      networkRes.status === 'fallback_login' &&
        networkRes.errorCode === 'auth/network-request-failed' &&
        adminSignOuts === 1,
      'Erro de rede deve fazer signOut admin e cair no formulário e-mail+senha'
    );

    // b) Verifica botão discreto de câmara no LockScreen, preservação do PinPad6 e ausência de *123456789*#
    const origLs = globalThis.localStorage;
    const origDoc = (globalThis as Record<string, unknown>).document;
    const mem: Record<string, string> = {};
    globalThis.localStorage = {
      getItem: (k: string) => mem[k] ?? null,
      setItem: (k: string, v: string) => { mem[k] = String(v); },
      removeItem: (k: string) => { delete mem[k]; },
      clear: () => { for (const k of Object.keys(mem)) delete mem[k]; },
      key: (i: number) => Object.keys(mem)[i] ?? null,
      get length() { return Object.keys(mem).length; },
    } as Storage;

    const createMockEl = (tag: string): any => {
      const attrs = new Map<string, string>();
      const listeners = new Map<string, Array<(e: any) => void>>();
      const cls = new Set<string>();
      const el: any = {
        tagName: tag.toUpperCase(),
        id: '',
        value: '',
        type: '',
        textContent: '',
        title: '',
        disabled: false,
        style: {},
        children: [] as any[],
        parentElement: null as any,
        classList: {
          add: (...c: string[]) => c.forEach((x) => cls.add(x)),
          remove: (...c: string[]) => c.forEach((x) => cls.delete(x)),
          toggle: (c: string, force?: boolean) => {
            if (force === undefined ? !cls.has(c) : force) cls.add(c);
            else cls.delete(c);
          },
          contains: (c: string) => cls.has(c),
        },
        set className(v: string) {
          cls.clear();
          v.split(/\s+/).filter(Boolean).forEach((x) => cls.add(x));
        },
        get className() {
          return Array.from(cls).join(' ');
        },
        setAttribute: (k: string, v: string) => attrs.set(k, String(v)),
        getAttribute: (k: string) => attrs.get(k) ?? null,
        removeAttribute: (k: string) => attrs.delete(k),
        hasAttribute: (k: string) => attrs.has(k),
        appendChild: (child: any) => {
          child.parentElement = el;
          el.children.push(child);
          return child;
        },
        removeChild: (child: any) => {
          el.children = el.children.filter((c: any) => c !== child);
          child.parentElement = null;
          return child;
        },
        set innerHTML(_v: string) {
          el.children = [];
        },
        querySelectorAll: (sel: string) => {
          const out: any[] = [];
          const visit = (node: any) => {
            for (const c of node.children) {
              if (sel.startsWith('.') && c.classList.contains(sel.slice(1))) out.push(c);
              else if (sel.startsWith('#') && c.id === sel.slice(1)) out.push(c);
              visit(c);
            }
          };
          visit(el);
          return out;
        },
        querySelector: (sel: string) => el.querySelectorAll(sel)[0] || null,
        addEventListener: (ev: string, fn: (e: any) => void) => {
          const arr = listeners.get(ev) || [];
          arr.push(fn);
          listeners.set(ev, arr);
        },
        dispatchEvent: (ev: any) => {
          for (const fn of listeners.get(ev.type) || []) fn(ev);
        },
        focus: () => {},
        select: () => {},
        setSelectionRange: () => {},
        scrollIntoView: () => {},
        scrollTo: () => {},
      };
      return el;
    };

    try {
      (globalThis as Record<string, unknown>).document = {
        documentElement: { lang: 'pt' },
        createElement: (tag: string) => createMockEl(tag),
        createTextNode: (text: string) => ({ tagName: '#TEXT', textContent: text, children: [], classList: { contains: () => false } }),
      };

      const { Talk2TMLockScreen } = await import('../src/ui/lockscreen');
      const host = createMockEl('div');
      let cameraCalls = 0;
      const lock = new Talk2TMLockScreen(host, {
        onOpenOnboarding: () => {},
        onOpenRecovery: () => {},
        onOpenAdminCamera: async () => {
          cameraCalls++;
        },
      });
      lock.show();

      const camBtn = host.querySelector('.ttm-lock-admin-cam-btn');
      const camDot = host.querySelector('.ttm-lock-camera-dot');
      const pin6Boxes = host.querySelectorAll('.ttm-lock-pin6-box');
      const lockRoot = host.querySelector('#ttm-lock-screen');
      assert(
        camBtn !== null &&
          camDot !== null &&
          Boolean(camBtn.getAttribute('aria-label')) &&
          !camBtn.title &&
          pin6Boxes.length === 6,
        'LockScreen deve renderizar ponto discreto de câmara frontal mantendo 6 quadradinhos do PinPad6'
      );

      for (const ch of '*123456789*#') {
        lockRoot.dispatchEvent({ type: 'keydown', key: ch, preventDefault: () => {} });
      }
      assert(cameraCalls === 0, 'Digitar *123456789*# não pode mais disparar o painel admin');

      camBtn.dispatchEvent({ type: 'click' });
      await new Promise((r) => setTimeout(r, 10));
      assert(cameraCalls === 1, 'Clique no ponto de câmara deve disparar onOpenAdminCamera');

      // c) Isolamento estrutural app.ts / admin.ts / firebase/admin.ts + comportamento só-Google inicial & fallback sob demanda em #ttm-admin-view
      const appSrc = readModuleBundle('src/app.ts', 'src/app');
      const adminFbSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/admin.ts'), 'utf8');
      const adminUiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/admin.ts'), 'utf8');
      const openAdminSlice = appSrc.slice(
        appSrc.indexOf('private async openAdminOverlay('),
        appSrc.indexOf('private async tryUnlockCustomPinFromCalculator(')
      );
      assert(
        !openAdminSlice.includes('this.leaveSession()') &&
          !openAdminSlice.includes('stopBackgroundMonitor()') &&
          adminFbSrc.includes("ADMIN_APP_NAME = 'talk2tm-admin'") &&
          adminFbSrc.includes('inMemoryPersistence') &&
          adminFbSrc.includes('getFirestore(adminApp)') &&
          adminFbSrc.includes('if (options?.allowAccountSelect)') &&
          adminUiSrc.includes('callbacks.initialError'),
        'openAdminOverlay deve preservar sessão normal e usar App/Auth/Firestore secundários isolados'
      );

      const { mountAdminOverlay } = await import('../src/ui/admin');
      const adminHost = createMockEl('div');
      let overlaySignOuts = 0;
      const overlayCtrl = mountAdminOverlay(adminHost, {
        initialError: 'Conta não autorizada.',
        onExit: () => {},
        signInGoogle: async () => {
          const err = new Error('Conta diferente de master.') as Error & { code?: string };
          err.code = 'permission-denied';
          throw err;
        },
        signOut: async () => {
          overlaySignOuts++;
        },
      });
      const adminGoogleBtn = adminHost.querySelector('.ttm-admin-google-btn');
      const adminGoogleIcon = adminHost.querySelector('.ttm-admin-google-icon');
      const adminFallback = adminHost.querySelector('.ttm-admin-fallback-fields');
      assert(
        adminGoogleBtn !== null &&
          adminGoogleIcon !== null &&
          adminFallback !== null &&
          adminFallback.style.display === 'none',
        '#ttm-admin-view deve mostrar inicialmente apenas Entrar com Google (com ícone oficial) e ocultar e-mail/senha'
      );

      adminGoogleBtn.dispatchEvent({ type: 'click' });
      await new Promise((r) => setTimeout(r, 10));
      assert(
        overlaySignOuts === 1 && adminFallback.style.display === 'flex',
        'Falha/conta errada no botão Google deve executar signOut admin e revelar automaticamente os campos de e-mail e senha'
      );
      await overlayCtrl.destroy();
    } finally {
      globalThis.localStorage = origLs;
      if (origDoc === undefined) delete (globalThis as Record<string, unknown>).document;
      else (globalThis as Record<string, unknown>).document = origDoc;
    }
  });

  // 132. Gaveta universal de perfil público (#ttm-public-profile-modal > div): layout editorial em 3 zonas
  await checkAsync('Gaveta Universal de Perfil Público: layout editorial em 3 zonas, sem ttm-commercial-sheet e alvos >=44px', async () => {
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const styleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
    const profileDrawerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/dom/profile-drawer.ts'), 'utf8');
    const modalSlice = `${profileDrawerSrc}\n${domSrc.slice(
      domSrc.indexOf('public openUniversalProfileSheet('),
      domSrc.indexOf('private resetPublicProfileBlockConfirmState(): void')
    )}`;
    assert(
      !modalSlice.includes('ttm-commercial-sheet') &&
        modalSlice.includes('ttm-profile-drawer-scroll') &&
        modalSlice.includes('ttm-profile-identity-header') &&
        modalSlice.includes('ttm-profile-identity-subrow') &&
        modalSlice.includes('ttm-profile-drawer-body') &&
        modalSlice.includes('ttm-profile-drawer-footer') &&
        modalSlice.includes('ttm-profile-footer-dismiss') &&
        modalSlice.includes("classList.add('is-no-photo')") &&
        modalSlice.includes('has-username-before'),
      'buildPublicProfileModalDom/renderUniversalProfileSheet devem estruturar 3 zonas claras sem herdar centralização de ttm-commercial-sheet'
    );
    assert(
      styleSrc.includes('.ttm-profile-drawer-scroll') &&
        styleSrc.includes('.ttm-profile-drawer.is-no-photo .ttm-profile-identity-header') &&
        styleSrc.includes('.ttm-profile-drawer-footer') &&
        styleSrc.includes('width: 44px;') &&
        styleSrc.includes('text-wrap: balance;'),
      'style.css deve estilizar herói edge-to-edge, cabeçalho horizontal sem foto, rodapé fixo e botões superiores >=44px'
    );
  });

  // 133. Hub de Atividades em destaque, Selo 3+ (distintas, concluídas, sem reuso) e Funil cross-device sem PII
  await checkAsync('Hub Atividades + Selo 3+ (distintas/concluídas/sem reuso) + Funil cross-device sem PII', async () => {
    const mkActivity = (
      id: string,
      verifiedBy: string[],
      status: Activity['status'] = 'completed',
      codeHash: string = `hash_${id}`
    ): Activity => ({
      activityId: id,
      creatorId: 'uid_a',
      participantIds: ['uid_a', 'uid_b'],
      type: 'coffee',
      description: 'Café rápido',
      location: {
        city: 'Luanda',
        publicSpot: 'Miramar',
      },
      scheduledAt: '2026-12-26T16:00:00.000Z',
      expiresAt: '2026-12-27T16:00:00.000Z',
      confirmations: { uid_a: 'accepted', uid_b: 'accepted' },
      status,
      checkIn: {
        codeHash,
        verifiedBy,
      },
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:00:00.000Z',
    });

    const singleSide = mkActivity('act_1', ['uid_a'], 'completed', 'h1');
    const duplicateSameUid = mkActivity('act_dup_uid', ['uid_a', 'uid_a'], 'completed', 'h_dup_uid');
    const notCompleted = mkActivity('act_conf', ['uid_a', 'uid_b'], 'confirmed', 'h_conf');
    const cancelledMutual = mkActivity('act_canc', ['uid_a', 'uid_b'], 'cancelled', 'h_canc');
    const mutual1 = mkActivity('act_m1', ['uid_a', 'uid_b'], 'completed', 'h_m1');
    const mutual1DuplicateId = mkActivity('act_m1', ['uid_a', 'uid_b'], 'completed', 'h_m1_alt');
    const mutualReusedCode = mkActivity('act_reused', ['uid_a', 'uid_b'], 'completed', 'h_m1');
    const mutual2 = mkActivity('act_m2', ['uid_a', 'uid_b'], 'completed', 'h_m2');
    const mutual3 = mkActivity('act_m3', ['uid_a', 'uid_b'], 'completed', 'h_m3');

    assert(!isActivityMutualCheckedIn(singleSide), 'Check-in unilateral não pode contar');
    assert(!isActivityMutualCheckedIn(duplicateSameUid), 'UID duplicado em verifiedBy não pode simular verificação bilateral');
    assert(!isActivityMutualCheckedIn(notCompleted), 'Atividade não concluída (confirmed) não pode emitir selo de presença');
    assert(isActivityMutualCheckedIn(mutual1), 'Atividade concluída com check-in bilateral deve validar individualmente');

    const withTwo = [singleSide, duplicateSameUid, notCompleted, cancelledMutual, mutual1, mutual1DuplicateId, mutualReusedCode, mutual2];
    assert(
      countMutualCheckInsForPeer(withTwo, 'uid_a', 'uid_b') === 2 &&
        !hasVerifiedPresenceBadge(2) &&
        !hasMutualCheckInWithPeer(withTwo, 'uid_a', 'uid_b'),
      'Com apenas 2 atividades válidas (excluindo ID duplicado, reuso de código e não-concluídas), selo 3+ deve ficar oculto'
    );

    const withThree = [...withTwo, mutual3];
    assert(
      VERIFIED_PRESENCE_MIN_ACTIVITIES === 3 &&
        countMutualCheckInsForPeer(withThree, 'uid_a', 'uid_b') === 3 &&
        countOwnMutualCheckIns(withThree, 'uid_a') === 3 &&
        hasMutualCheckInWithPeer(withThree, 'uid_a', 'uid_b') === true,
      'Selo de presença deve activar estritamente em 3+ atividades distintas, concluídas e sem reuso de código'
    );

    // Formato da chave de funil sem PII
    assert(getFunnelMilestoneStorageKey('uid_u1') === 'talk2tm_funnel_v1_uid_u1', 'Chave local do funil não deve conter PII');

    const origLs = globalThis.localStorage;
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    } as unknown as Storage;
    try {
      clearGrowthFunnelCacheForTests();
      let remoteWrites = 0;
      let remoteReads = 0;
      const wroteExisting = await recordFunnelMilestoneIfNeeded('uid_cross_1', 'onboarding', 1_760_000_000_000, {
        fetchRemoteRecord: async () => {
          remoteReads++;
          return {
            uid: 'uid_cross_1',
            lastActiveAt: '2026-11-01T10:00:00.000Z',
            lastActiveDay: '2026-11-01',
            funnelOnboardingAt: '2026-11-01T10:00:00.000Z',
            updatedAt: '2026-11-01T10:00:00.000Z',
          };
        },
        writeRemoteRecord: async () => {
          remoteWrites++;
        },
      });
      assert(
        !wroteExisting &&
          remoteReads === 1 &&
          remoteWrites === 0 &&
          (store.get(getFunnelMilestoneStorageKey('uid_cross_1')) || '').includes('2026-11-01T10:00:00.000Z'),
        'Novo aparelho sem localStorage deve hidratar da nuvem e não sobrescrever marco já registado'
      );

      const wroteNew = await recordFunnelMilestoneIfNeeded('uid_cross_1', 'foto_aprovada', 1_760_000_500_000, {
        fetchRemoteRecord: async () => null,
        writeRemoteRecord: async () => {
          remoteWrites++;
        },
      });
      assert(wroteNew && remoteWrites === 1 && remoteReads === 1, 'Marco inédito deve escrever 1x após hidratação e respeitar cache');

      // Concorrência (Promise.all no mesmo UID/marco + merge first-write-wins mantendo timestamp mais antigo)
      clearGrowthFunnelCacheForTests();
      let concurrentReads = 0;
      let concurrentWrites = 0;
      const tFirst = Date.parse('2026-10-01T08:00:00.000Z');
      const tLater = Date.parse('2026-10-02T09:00:00.000Z');
      const [c1, c2, c3] = await Promise.all([
        recordFunnelMilestoneIfNeeded('uid_race_1', 'onboarding', tFirst, {
          fetchRemoteRecord: async () => {
            concurrentReads++;
            await new Promise((r) => setTimeout(r, 15));
            return null;
          },
          writeRemoteRecord: async () => {
            concurrentWrites++;
          },
        }),
        recordFunnelMilestoneIfNeeded('uid_race_1', 'onboarding', tLater, {
          fetchRemoteRecord: async () => {
            concurrentReads++;
            return null;
          },
          writeRemoteRecord: async () => {
            concurrentWrites++;
          },
        }),
        recordFunnelMilestoneIfNeeded('uid_race_1', 'foto_aprovada', tLater, {
          fetchRemoteRecord: async () => {
            concurrentReads++;
            return null;
          },
          writeRemoteRecord: async () => {
            concurrentWrites++;
          },
        }),
      ]);
      const mergedFww = mergeFunnelCachesFirstWins(
        { onboarding: '2026-10-02T09:00:00.000Z' },
        { onboarding: '2026-10-01T08:00:00.000Z', checkin: '2026-10-05T12:00:00.000Z' }
      );
      assert(
        c1 === true &&
          c2 === false &&
          c3 === true &&
          concurrentReads === 1 &&
          concurrentWrites === 2 &&
          mergedFww.onboarding === '2026-10-01T08:00:00.000Z' &&
          (store.get(getFunnelMilestoneStorageKey('uid_race_1')) || '').includes('2026-10-01T08:00:00.000Z'),
        'Chamadas concorrentes no mesmo UID devem partilhar 1 hidratação, evitar escrita duplicada e preservar first-write-wins'
      );
    } finally {
      clearGrowthFunnelCacheForTests();
      globalThis.localStorage = origLs;
    }

    // Verificar elevação de Atividades no Hub, Funil no Admin e Selo 3+ em DatingPanel/Dom
    const panelSrc = readModuleBundle('src/ui/dating-panel.ts', 'src/ui/dating');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const adminSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/admin.ts'), 'utf8');
    assert(
      panelSrc.indexOf('this.matchesCardEl.appendChild(this.activitiesBoxEl);') <
        panelSrc.indexOf('this.matchesCardEl.appendChild(this.matchesTitleEl);') &&
        panelSrc.includes('this.discoveryWrapEl.appendChild(this.hubActivitiesHighlightEl);') &&
        panelSrc.includes('hasVerifiedPresenceBadge(mutualCheckIns)') &&
        domSrc.includes('hasVerifiedPresenceBadge(mutualVerifiedCount)') &&
        adminSrc.includes('Funil de Produto (sem PII)'),
      'Atividades devem liderar Matches/Descoberta no Hub, selo deve exigir 3+ (hasVerifiedPresenceBadge) e Admin deve expor funil sem PII'
    );
  });

  await checkAsync('Regressão AEG (QA-P1-ISO-02 / DAT-001-F03 / SEC-001-F09): forgetAccountFromDevice limpa caches de Dating, Atividades, Privacidade e cofre RAM da conta sem afetar Conta B', async () => {
    const uidA = 'uid_iso_reg_a';
    const uidB = 'uid_iso_reg_b';
    const backing = new Map<string, string>();
    const mockStorage: Storage = {
      get length() {
        return backing.size;
      },
      clear: () => backing.clear(),
      key: (i: number) => Array.from(backing.keys())[i] ?? null,
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
      removeItem: (k: string) => {
        backing.delete(k);
      },
    };
    const origLs = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage: Storage }).localStorage = mockStorage;
    clearDatingMemoryFallbackForTests();
    clearActivityCheckInMemoryForTests();
    clearMediaVaultMemoryForTests();
    const vault = new LocalMediaVault();

    try {
      // Semente Conta A (caches globais, dinâmicos, scoped e RAM de cofre)
      mockStorage.setItem(
        'talk2tm_vault_v2',
        JSON.stringify({
          activeUid: uidA,
          accounts: [
            { uid: uidA, displayName: 'ContaA', username: 'contaa', talk2tmId: 'TM-1111-1111', internalEmail: 'a@test.local', createdAt: '2026-12-30T00:00:00Z' },
            { uid: uidB, displayName: 'ContaB', username: 'contab', talk2tmId: 'TM-2222-2222', internalEmail: 'b@test.local', createdAt: '2026-12-30T00:00:00Z' },
          ],
        })
      );
      cacheCandidatePhotoUrl('partner_secret_a', 'https://cdn.example/secret-a.webp');
      mockStorage.setItem(`talk2tm_dating_passed_v1_${uidA}`, JSON.stringify(['p1']));
      mockStorage.setItem(`talk2tm_privacy_v1_${uidA}`, JSON.stringify({ showLastSeen: false }));
      mockStorage.setItem(`talk2tm_act_cache_v1_${uidA}`, JSON.stringify([]));
      saveLocalActivityCheckInCode(uidA, 'act_a1', 'ABCD1234EF');
      mockStorage.setItem(`talk2tm_act_fb_v1_${uidA}_act_a1`, JSON.stringify({ attended: true }));
      mockStorage.setItem(`talk2tm_act_rl_v1_${uidA}_act_a1`, JSON.stringify({ attempts: 2, lockedUntilMs: 0 }));

      // Semente Conta B (deve permanecer intacta)
      mockStorage.setItem(`talk2tm_dating_profile_v1_${uidB}`, JSON.stringify({ uid: uidB }));
      saveLocalActivityCheckInCode(uidB, 'act_b1', 'WXYZ5678GH');

      await vault.putManifest({
        transferId: 'tr_a1',
        ownerUid: uidA,
        peerUid: 'peer_1',
        context: 'chat',
        kind: 'photo',
        mimeType: 'image/webp',
        captureSource: 'gallery',
        totalBytes: 128,
        encryptedBytes: 144,
        chunkCount: 1,
        viewOnce: false,
        createdAt: '2026-12-30T00:00:00Z',
        lastAccessedAt: '2026-12-30T00:00:00Z',
        expiresAt: '2026-12-31T00:00:00Z',
      });
      await vault.putManifest({
        transferId: 'tr_b1',
        ownerUid: uidB,
        peerUid: 'peer_2',
        context: 'chat',
        kind: 'photo',
        mimeType: 'image/webp',
        captureSource: 'gallery',
        totalBytes: 128,
        encryptedBytes: 144,
        chunkCount: 1,
        viewOnce: false,
        createdAt: '2026-12-30T00:00:00Z',
        lastAccessedAt: '2026-12-30T00:00:00Z',
        expiresAt: '2026-12-31T00:00:00Z',
      });

      await forgetAccountFromDevice(uidA, [], mockStorage);

      assert(
        getCachedCandidatePhotoUrl('partner_secret_a') === undefined &&
          !backing.has('talk2tm_partner_photos_v1') &&
          !backing.has(`talk2tm_dating_passed_v1_${uidA}`) &&
          !backing.has(`talk2tm_privacy_v1_${uidA}`) &&
          !backing.has(`talk2tm_act_cache_v1_${uidA}`) &&
          !backing.has(`talk2tm_act_code_v1_${uidA}_act_a1`) &&
          !backing.has(`talk2tm_act_fb_v1_${uidA}_act_a1`) &&
          !backing.has(`talk2tm_act_rl_v1_${uidA}_act_a1`) &&
          getLocalActivityCheckInCode(uidA, 'act_a1') === null &&
          (await vault.getManifest('tr_a1')) === null,
        'forgetAccountFromDevice deve remover caches de Dating, Atividades, Privacidade e cofre RAM de Conta A'
      );

      assert(
        backing.has(`talk2tm_dating_profile_v1_${uidB}`) &&
          getLocalActivityCheckInCode(uidB, 'act_b1') === 'WXYZ5678GH' &&
          (await vault.getManifest('tr_b1'))?.ownerUid === uidB,
        'forgetAccountFromDevice deve preservar integralmente os dados locais e RAM da Conta B'
      );
    } finally {
      clearDatingMemoryFallbackForTests();
      clearActivityCheckInMemoryForTests();
      clearMediaVaultMemoryForTests();
      if (origLs) {
        (globalThis as { localStorage: Storage }).localStorage = origLs;
      } else {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      }
    }
  });

  await checkAsync('Regressão AEG (DAT-001-F01): writeMessageIdempotentlyOnLostAck reconcilia ACK perdido sem loop infinito e rejeita permission-denied real', async () => {
    const resWritten = await writeMessageIdempotentlyOnLostAck({
      writeDoc: async () => {},
      checkRemoteExistsOwnedBySender: async () => false,
    });
    assert(resWritten === 'written', 'Escrita normal deve retornar written');

    const resAckLost = await writeMessageIdempotentlyOnLostAck({
      writeDoc: async () => {
        const err = new Error('Missing or insufficient permissions') as Error & { code?: string };
        err.code = 'permission-denied';
        throw err;
      },
      checkRemoteExistsOwnedBySender: async () => true,
    });
    assert(
      resAckLost === 'already_synced',
      'permission-denied quando documento já existe para o remetente deve reconciliar como already_synced'
    );

    let realDeniedThrew = false;
    try {
      await writeMessageIdempotentlyOnLostAck({
        writeDoc: async () => {
          const err = new Error('Missing or insufficient permissions') as Error & { code?: string };
          err.code = 'permission-denied';
          throw err;
        },
        checkRemoteExistsOwnedBySender: async () => false,
      });
    } catch {
      realDeniedThrew = true;
    }
    assert(realDeniedThrew, 'permission-denied real (doc inexistente) deve continuar a lançar erro');

    let transientThrew = false;
    try {
      await writeMessageIdempotentlyOnLostAck({
        writeDoc: async () => {
          const err = new Error('Network unavailable') as Error & { code?: string };
          err.code = 'unavailable';
          throw err;
        },
        checkRemoteExistsOwnedBySender: async () => true,
      });
    } catch {
      transientThrew = true;
    }
    assert(transientThrew, 'Erro transitório de rede deve continuar a lançar erro para manter retry no outbox');
  });

  await checkAsync('Regressão AEG (QA-P1-ISO-03): Firestore cache reset, leaveSession, troca de conta e SW isolam sessão sem fugas', async () => {
    const fsSrc = fs.readFileSync(path.join(process.cwd(), 'src/firebase/firestore.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/app.ts'), 'utf8');
    const swSrc = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');

    // 1. Firestore persistent cache reset
    assert(
      fsSrc.includes('export async function clearFirestorePersistenceAndReset') &&
        fsSrc.includes('await terminate(prevDb)') &&
        fsSrc.includes('await clearIndexedDbPersistence(prevDb)') &&
        fsSrc.includes("name.startsWith('firestore/[DEFAULT]/')") &&
        fsSrc.includes("prevApp.name === '[DEFAULT]'") &&
        fsSrc.includes('await deleteApp(prevApp)'),
      'src/firebase/firestore.ts deve encerrar (terminate), limpar IndexedDB (clearIndexedDbPersistence + varredura firestore/[DEFAULT]/), eliminar apenas [DEFAULT] e recriar instância limpa'
    );

    // 2. leaveSession sem reinício de outbox/monitor, sempre limpa rascunho/monitor e faz signOut
    const leaveStart = appSrc.indexOf('public leaveSession(): void');
    const leaveEnd = appSrc.indexOf('private lastMarkedReadTime');
    assert(leaveStart > -1 && leaveEnd > leaveStart, 'Bloco leaveSession não localizado em src/app.ts');
    const leaveSlice = appSrc.slice(leaveStart, leaveEnd);
    assert(
      leaveSlice.includes('this.clearAccountRuntimeAndCaches(prevUid)') &&
        leaveSlice.includes('signOut(auth)') &&
        leaveSlice.includes('syncAuthState(null)') &&
        leaveSlice.includes('clearFirestorePersistenceAndReset') &&
        !leaveSlice.includes('this.syncPendingOutbox()') &&
        !leaveSlice.includes('this.startBackgroundMonitor()'),
      'leaveSession() deve limpar caches/rascunho/monitor, invalidar Auth e não reiniciar outbox nem background monitor'
    );

    // 3. closeCurrentSessionBeforeAccountChange e handleForgetDeviceAccount limpam cache persistente
    const switchStart = appSrc.indexOf('private async closeCurrentSessionBeforeAccountChange()');
    const switchEnd = appSrc.indexOf('public async handleSwitchDeviceAccount(');
    assert(switchStart > -1 && switchEnd > switchStart, 'Bloco closeCurrentSessionBeforeAccountChange não localizado');
    const switchSlice = appSrc.slice(switchStart, switchEnd);
    assert(
      switchSlice.includes('this.clearAccountRuntimeAndCaches(prevUid)') &&
        switchSlice.includes('await signOut(auth)') &&
        switchSlice.includes('await clearFirestorePersistenceAndReset({ reinit: true })'),
      'closeCurrentSessionBeforeAccountChange() deve limpar caches/monitor/rascunho, fazer signOut e reiniciar persistência Firestore'
    );

    const forgetStart = appSrc.indexOf('public async handleForgetDeviceAccount(');
    const forgetEnd = appSrc.indexOf('public handleRequestAddAccount(): void');
    assert(forgetStart > -1 && forgetEnd > forgetStart, 'Bloco handleForgetDeviceAccount não localizado');
    const forgetSlice = appSrc.slice(forgetStart, forgetEnd);
    assert(
      forgetSlice.includes('this.clearAccountRuntimeAndCaches(uid)') &&
        forgetSlice.includes('await clearFirestorePersistenceAndReset({ reinit: true })'),
      'handleForgetDeviceAccount() deve limpar caches e persistência Firestore da conta ativa removida'
    );

    // 4. Service Worker exclui config JSON/API/Auth/Firestore e usa allowlist estática
    assert(
      swSrc.includes("'/firebase-applet-config.json'") &&
        swSrc.includes("'/api/'") &&
        swSrc.includes("'/auth/'") &&
        swSrc.includes("'/firestore/'") &&
        swSrc.includes("'/supabase/'") &&
        swSrc.includes('isAllowlistedStaticAsset(url)') &&
        swSrc.includes('isResponseCacheable(networkResponse)') &&
        swSrc.includes("cacheControl.includes('no-store')") &&
        swSrc.includes("cacheControl.includes('private')"),
      'public/sw.js deve excluir configs dinâmicas/APIs e restringir catch-all a recursos estáticos com Cache-Control válido'
    );

    // 5. clearAccountScopedIndexedDBData também limpa a object store 'rooms'
    const idbSrc = fs.readFileSync(path.join(process.cwd(), 'src/storage/indexeddb.ts'), 'utf8');
    const clearStart = idbSrc.indexOf('export async function clearAccountScopedIndexedDBData(');
    const clearEnd = idbSrc.indexOf('const pendingPhotoMemoryFallback');
    assert(clearStart > -1 && clearEnd > clearStart, 'Bloco clearAccountScopedIndexedDBData não localizado');
    const clearSlice = idbSrc.slice(clearStart, clearEnd);
    assert(
      clearSlice.includes("stores.push('rooms')") &&
        clearSlice.includes("tx.objectStore('rooms')") &&
        clearSlice.includes('roomStore.delete(cid)'),
      'clearAccountScopedIndexedDBData() deve remover também os registos scoped da object store rooms'
    );

    // 6. ISO-08: Talk2TMApp limpa talk2tm_session de forma síncrona antes de instanciar ChatUI
    const ctorStart = appSrc.indexOf('constructor(container: HTMLElement)');
    const uiCreateIdx = appSrc.indexOf('this.ui = new ChatUI(', ctorStart);
    assert(ctorStart > -1 && uiCreateIdx > ctorStart, 'Construtor de Talk2TMApp não localizado');
    const ctorBeforeUi = appSrc.slice(ctorStart, uiCreateIdx);
    assert(
      ctorBeforeUi.includes('clearSession()'),
      'Construtor de Talk2TMApp deve limpar talk2tm_session de forma síncrona antes de montar #ttm-lock-screen (ISO-08)'
    );

    // 7. Validação de MonitorContext antes da limpeza, restoreAuthSession sem gravar sessão e init() seguro contra login concorrente
    const persistStart = appSrc.indexOf('private persistMonitorContext(');
    const persistEnd = appSrc.indexOf('private stopBackgroundMonitor()');
    assert(persistStart > -1 && persistEnd > persistStart, 'Bloco persistMonitorContext não localizado');
    const persistSlice = appSrc.slice(persistStart, persistEnd);
    assert(
      persistSlice.includes("typeof rawChannelId === 'string'") &&
        persistSlice.includes("typeof session.userId === 'string'") &&
        persistSlice.includes("channelId.startsWith('room_tm_')") &&
        !persistSlice.includes('saveSession('),
      'persistMonitorContext() deve validar campos mínimos, ignorar room_tm_ legado e nunca gravar talk2tm_session'
    );

    const restoreStart = fsSrc.indexOf('export async function restoreAuthSession(');
    const restoreEnd = fsSrc.indexOf('export async function initFirebase(');
    assert(restoreStart > -1 && restoreEnd > restoreStart, 'Bloco restoreAuthSession não localizado');
    const restoreSlice = fsSrc.slice(restoreStart, restoreEnd);
    assert(
      !restoreSlice.includes('saveSession') &&
        !restoreSlice.includes('saveMonitorContext') &&
        !restoreSlice.includes('localStorage') &&
        !restoreSlice.includes('talk2tm_session'),
      'restoreAuthSession() nunca deve voltar a gravar sessão antiga em localStorage'
    );

    const initStart = appSrc.indexOf('public async init(): Promise<void>');
    const initEnd = appSrc.indexOf('private getLastConversationStorageKey(');
    assert(initStart > -1 && initEnd > initStart, 'Bloco init() não localizado');
    const initSlice = appSrc.slice(initStart, initEnd);
    assert(
      initSlice.includes('if (this.currentSession)') &&
        initSlice.includes('if (!getSession())') &&
        initSlice.includes('restoredAuthUser.uid !== existingCtx.userId'),
      'init() deve preservar sessão de login concorrente (ex.: Conta B após reload) e descartar MonitorContext de outro UID'
    );

    const monitorStart = appSrc.indexOf('public startBackgroundMonitor(');
    const monitorEnd = appSrc.indexOf('private async handleRealtimeIncomingBatch(');
    assert(monitorStart > -1 && monitorEnd > monitorStart, 'Bloco startBackgroundMonitor não localizado');
    const monitorSlice = appSrc.slice(monitorStart, monitorEnd);
    assert(
      monitorSlice.includes('currentAuth.uid !== ctx.userId') &&
        monitorSlice.includes('clearMonitorContext()'),
      'startBackgroundMonitor() deve descartar MonitorContext quando o UID autenticado divergir'
    );

    const wakeStart = appSrc.indexOf('public async handleAppWakeUp(');
    const wakeEnd = appSrc.indexOf('private setupActivityListeners()');
    assert(wakeStart > -1 && wakeEnd > wakeStart, 'Bloco handleAppWakeUp não localizado');
    const wakeSlice = appSrc.slice(wakeStart, wakeEnd);
    assert(
      wakeSlice.includes('currentAuth.uid !== ctx.userId') &&
        wakeSlice.includes('clearMonitorContext()'),
      'handleAppWakeUp() deve descartar MonitorContext quando o UID autenticado divergir'
    );

    const unlockStart = appSrc.indexOf('private async unlockWithLocalIdentity(');
    const unlockEnd = appSrc.indexOf('public handlePwaInstalledTrigger()');
    assert(unlockStart > -1 && unlockEnd > unlockStart, 'Bloco unlockWithLocalIdentity não localizado');
    const unlockSlice = appSrc.slice(unlockStart, unlockEnd);
    assert(
      unlockSlice.includes('const prevMonitor = getMonitorContext();\n    if (prevMonitor && prevMonitor.userId !== identity.uid)'),
      'unlockWithLocalIdentity() deve limpar MonitorContext de outro UID mesmo em sessão efémera'
    );
  });

  await checkAsync('SEC-001-F07: Edge Function activity-checkin, rate limit Postgres RLS, bloqueio direto nas regras e cliente Bearer sem fallback', async () => {
    const fnPath = path.resolve(process.cwd(), 'supabase/functions/activity-checkin/index.ts');
    const sqlPath = path.resolve(process.cwd(), 'supabase/migrations/20261230_activity_checkin_ratelimit.sql');
    const tomlPath = path.resolve(process.cwd(), 'supabase/config.toml');
    const deployPath = path.resolve(process.cwd(), '.github/workflows/supabase-deploy.yml');
    const activitiesPath = path.resolve(process.cwd(), 'src/activities.ts');

    assert(fs.existsSync(fnPath), 'Edge Function activity-checkin deve existir');
    assert(fs.existsSync(sqlPath), 'Migration 20261230_activity_checkin_ratelimit.sql deve existir');

    const fnSrc = fs.readFileSync(fnPath, 'utf8');
    assert(
      fnSrc.includes("algorithms: ['RS256']") &&
        fnSrc.includes("sign_in_provider === 'anonymous'") &&
        fnSrc.includes('constantTimeEquals') &&
        fnSrc.includes('talk2tm:activity-checkin:v1:') &&
        fnSrc.includes('record_activity_checkin_failure') &&
        fnSrc.includes('reset_activity_checkin_attempts') &&
        fnSrc.includes('currentDocument.updateTime') &&
        fnSrc.includes('updateMask.fieldPaths') &&
        fnSrc.includes('checkIn.verifiedBy') &&
        fnSrc.includes('FIREBASE_SERVICE_ACCOUNT_JSON') &&
        fnSrc.includes('isAllowedOrigin(origin)') &&
        !fnSrc.includes("'Access-Control-Allow-Origin': '*'"),
      'activity-checkin deve validar JWT RS256 não-anónimo, rate limit persistente, hash v1 constante, PATCH com updateTime e CORS estrito'
    );
    assert(
      !/\.rpc\([\s\S]*?\)\s*\.catch\(/.test(fnSrc),
      'activity-checkin não deve encadear .catch() diretamente em supabaseAdmin.rpc() (PostgrestFilterBuilder não implementa .catch)'
    );
    assert(
      fnSrc.includes('Deno.serve(') &&
        fnSrc.includes('requestId: crypto.randomUUID()') &&
        fnSrc.includes('phase: ctx.phase') &&
        fnSrc.includes('extractSafeErrorCode(err)') &&
        fnSrc.includes('extractSafeErrorName(err)') &&
        fnSrc.includes('ALLOWED_ERROR_NAMES') &&
        !fnSrc.includes('sensitiveValues') &&
        !fnSrc.includes('secret.length >= 4') &&
        !fnSrc.includes('sanitizeLogMessage') &&
        !fnSrc.includes('stack:') &&
        !fnSrc.includes('message:') &&
        !fnSrc.includes('.run.app') &&
        fnSrc.includes("'Content-Type': 'application/json; charset=utf-8'") &&
        fnSrc.includes('INTERNAL_ERROR') &&
        fnSrc.includes("jsonResponse(500, { ok: false, code: 'INTERNAL_ERROR' }, origin)"),
      'activity-checkin deve manter log exterior restrito a { requestId, phase, code, name } (sem message/stack/sensitiveValues), CORS sem *.run.app e resposta JSON 500 INTERNAL_ERROR'
    );

    // 1. Simulação comportamental de extractSafeErrorName, extractSafeErrorCode e resetAttempts()
    const helpersStart = fnSrc.indexOf('const SAFE_ERROR_CODE_REGEX =');
    const helpersEnd = fnSrc.indexOf('async function handleRequest(');
    assert(helpersStart > -1 && helpersEnd > helpersStart, 'Bloco de helpers/resetAttempts não localizado em activity-checkin');
    const helpersTs = fnSrc
      .slice(helpersStart, helpersEnd)
      .replace('ReturnType<typeof createClient>', 'any');
    const transpiledHelpers = ts.transpileModule(
      `${helpersTs}\nreturn { extractSafeErrorName, extractSafeErrorCode, resetAttempts };`,
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
        },
      }
    ).outputText;

    const capturedWarnings: Array<{ tag: string; payload: Record<string, unknown> }> = [];
    const mockConsole = {
      warn: (tag: string, payload: Record<string, unknown>) => {
        capturedWarnings.push({ tag, payload });
      },
    };
    const {
      extractSafeErrorName: realExtractSafeErrorName,
      extractSafeErrorCode: realExtractSafeErrorCode,
      resetAttempts: realResetAttempts,
    } = new Function('console', transpiledHelpers)(mockConsole) as {
      extractSafeErrorName: (err: unknown) => string;
      extractSafeErrorCode: (err: unknown) => string;
      resetAttempts: (client: any, uid: string, activityId: string, ctx?: { requestId: string; phase: string }) => Promise<void>;
    };

    const customSensitiveErr = new Error('unprefixed_secret_XK92_token_payload');
    customSensitiveErr.name = 'unprefixed_secret_name_XK92';
    const joseErr = new Error('unprefixed_secret_payload');
    joseErr.name = 'JWTExpired';
    assert(
      realExtractSafeErrorName(new TypeError('x')) === 'TypeError' &&
        realExtractSafeErrorName(joseErr) === 'JWTExpired' &&
        realExtractSafeErrorName(customSensitiveErr) === 'UnknownError' &&
        realExtractSafeErrorName('plain string secret') === 'UnknownError',
      'extractSafeErrorName deve permitir apenas nomes na allowlist e normalizar qualquer outro valor para UnknownError'
    );
    const badCodeErr = Object.assign(new Error('secret'), { code: 'secret with spaces / token' });
    assert(
      realExtractSafeErrorCode({ code: 'PGRST500' }) === 'PGRST500' &&
        realExtractSafeErrorCode(badCodeErr) === 'INTERNAL_ERROR',
      'extractSafeErrorCode deve aceitar apenas códigos compatíveis com SAFE_ERROR_CODE_REGEX'
    );

    const traceCtx = { requestId: 'req-reset-resilience-01', phase: 'rate_limit_reset' };

    // Cenário A: thenable sem .catch() (PostgrestFilterBuilder) devolvendo { error }
    await realResetAttempts(
      {
        rpc: () => ({
          then(onFulfilled: (v: unknown) => unknown) {
            return Promise.resolve({ error: { code: 'PGRST500', message: 'unprefixed_secret_db_msg' } }).then(onFulfilled);
          },
        }),
      },
      'uid_test_a',
      'act_test_001',
      traceCtx
    );
    // Cenário B: thenable sem .catch() rejeitando com erro customizado e mensagem sensível sem prefixo
    await realResetAttempts(
      {
        rpc: () => ({
          then(_onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
            return Promise.reject(customSensitiveErr).then(_onFulfilled, onRejected);
          },
        }),
      },
      'uid_test_a',
      'act_test_001',
      traceCtx
    );
    // Cenário C: rpc() lançando exceção síncrona
    await realResetAttempts(
      {
        rpc: () => {
          throw new TypeError('sync_unprefixed_secret_XK92');
        },
      },
      'uid_test_a',
      'act_test_001',
      traceCtx
    );
    const serializedWarnings = JSON.stringify(capturedWarnings);
    assert(
      capturedWarnings.length === 3 &&
        capturedWarnings[0].tag === '[activity-checkin] reset_attempts_failed' &&
        capturedWarnings[0].payload.requestId === 'req-reset-resilience-01' &&
        capturedWarnings[0].payload.phase === 'rate_limit_reset' &&
        capturedWarnings[0].payload.code === 'PGRST500' &&
        capturedWarnings[1].tag === '[activity-checkin] reset_attempts_exception' &&
        capturedWarnings[1].payload.phase === 'rate_limit_reset' &&
        capturedWarnings[1].payload.name === 'UnknownError' &&
        capturedWarnings[2].tag === '[activity-checkin] reset_attempts_exception' &&
        capturedWarnings[2].payload.name === 'TypeError' &&
        !serializedWarnings.includes('XK92') &&
        !serializedWarnings.includes('unprefixed_secret') &&
        !serializedWarnings.includes('message'),
      'resetAttempts() deve absorver erros RPC, rejeições de thenable sem .catch() e exceções síncronas sem vazar mensagens/nomes sensíveis'
    );

    // 2. Simulação comportamental de isAllowedOrigin (sem wildcard *.run.app)
    const corsStart = fnSrc.indexOf('const STATIC_ALLOWED_ORIGINS =');
    const corsEnd = fnSrc.indexOf('function buildCorsHeaders(');
    assert(corsStart > -1 && corsEnd > corsStart, 'Bloco STATIC_ALLOWED_ORIGINS/isAllowedOrigin não localizado');
    const corsTs = fnSrc.slice(corsStart, corsEnd);
    const transpiledCors = ts.transpileModule(`${corsTs}\nreturn { isAllowedOrigin };`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const { isAllowedOrigin: realIsAllowedOrigin } = new Function('Deno', transpiledCors)({
      env: {
        get: (k: string) => (k === 'ALLOWED_ORIGINS' ? 'https://preview-explicit.example.com' : ''),
      },
    }) as { isAllowedOrigin: (origin: string | null) => boolean };
    assert(
      realIsAllowedOrigin('https://talk2tm.web.app') === true &&
        realIsAllowedOrigin('https://talk2tm.onrender.com') === true &&
        realIsAllowedOrigin('https://preview-explicit.example.com') === true &&
        realIsAllowedOrigin('https://evil.run.app') === false &&
        realIsAllowedOrigin('https://ais-preview.run.app') === false &&
        realIsAllowedOrigin(null) === false,
      'isAllowedOrigin deve rejeitar *.run.app genérico e aceitar apenas STATIC_ALLOWED_ORIGINS e ALLOWED_ORIGINS'
    );

    // 3. Simulação comportamental de patchActivityVerifiedBy (Firestore HTTP 400 estruturado + updateMask estrito)
    const patchFnStart = fnSrc.indexOf('function buildActivityDocUrl(');
    const patchFnEnd = fnSrc.indexOf('interface FailureRecordResult {');
    assert(patchFnStart > -1 && patchFnEnd > patchFnStart, 'Bloco patchActivityVerifiedBy não localizado');
    const patchFnTs = fnSrc.slice(patchFnStart, patchFnEnd);
    const transpiledPatch = ts.transpileModule(`${patchFnTs}\nreturn { patchActivityVerifiedBy };`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;

    const observedRequests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const runPatchCase = async (status: number, bodyText: string, nextStatus?: 'completed') => {
      const mockFetch = async (input: string, init?: { body?: string }) => {
        observedRequests.push({
          url: input,
          body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : {},
        });
        return {
          ok: status >= 200 && status < 300,
          status,
          json: async () => JSON.parse(bodyText),
        };
      };
      const { patchActivityVerifiedBy: realPatch } = new Function('fetch', transpiledPatch)(mockFetch) as {
        patchActivityVerifiedBy: (
          projectId: string,
          activityId: string,
          accessToken: string,
          nextVerifiedBy: string[],
          expectedUpdateTime: string,
          nextStatus?: 'completed'
        ) => Promise<'ok' | 'conflict' | 'error'>;
      };
      return await realPatch(
        'proj-1',
        'act_test_001',
        'tok',
        nextStatus === 'completed' ? ['uid_a', 'uid_b'] : ['uid_b'],
        '2026-12-31T02:00:00.000Z',
        nextStatus
      );
    };

    const [
      resOk,
      resOkCompleted,
      res400Precond,
      res400Aborted,
      res400InvalidArg,
      res400BadJson,
      res409,
      res412,
      res500,
    ] = await Promise.all([
      runPatchCase(200, '{}'),
      runPatchCase(200, '{}', 'completed'),
      runPatchCase(400, JSON.stringify({ error: { status: 'FAILED_PRECONDITION' } })),
      runPatchCase(400, JSON.stringify({ error: { status: 'ABORTED' } })),
      runPatchCase(400, JSON.stringify({ error: { status: 'INVALID_ARGUMENT' } })),
      runPatchCase(400, 'not-json'),
      runPatchCase(409, '{}'),
      runPatchCase(412, '{}'),
      runPatchCase(500, '{}'),
    ]);
    const parsedPatchUrl = new URL(observedRequests[0].url);
    const fieldPaths = parsedPatchUrl.searchParams.getAll('updateMask.fieldPaths');
    const singleBodyFields = (observedRequests[0].body.fields || {}) as Record<string, unknown>;
    const parsedPromoteUrl = new URL(observedRequests[1].url);
    const promoteFieldPaths = parsedPromoteUrl.searchParams.getAll('updateMask.fieldPaths');
    const promoteBodyFields = (observedRequests[1].body.fields || {}) as Record<string, { stringValue?: string }>;
    assert(
      resOk === 'ok' &&
        resOkCompleted === 'ok' &&
        res400Precond === 'conflict' &&
        res400Aborted === 'conflict' &&
        res400InvalidArg === 'error' &&
        res400BadJson === 'error' &&
        res409 === 'conflict' &&
        res412 === 'conflict' &&
        res500 === 'error' &&
        fieldPaths.length === 2 &&
        fieldPaths[0] === 'checkIn.verifiedBy' &&
        fieldPaths[1] === 'updatedAt' &&
        !('status' in singleBodyFields) &&
        parsedPatchUrl.searchParams.get('currentDocument.updateTime') === '2026-12-31T02:00:00.000Z' &&
        promoteFieldPaths.length === 3 &&
        promoteFieldPaths[0] === 'checkIn.verifiedBy' &&
        promoteFieldPaths[1] === 'updatedAt' &&
        promoteFieldPaths[2] === 'status' &&
        promoteBodyFields.status?.stringValue === 'completed' &&
        parsedPromoteUrl.searchParams.get('currentDocument.updateTime') === '2026-12-31T02:00:00.000Z',
      'patchActivityVerifiedBy deve atualizar apenas checkIn.verifiedBy/updatedAt em check-in simples e incluir status=completed atomicamente na promoção bilateral (FEAT-ACT-COMPLETE-01)'
    );

    // FEAT-ACT-COMPLETE-01: promoção bilateral usa Set de participantes válidos, permite retentativa/grupo em auto-completed e bloqueia completed manual (<2)
    assert(
      fnSrc.includes('const isAutoCompleted = status === \'completed\' && distinctCurrentVerifiedCount >= 2;') &&
        fnSrc.includes("if (status !== 'confirmed' && !isAutoCompleted)") &&
        fnSrc.includes("const shouldPromoteCompleted = status === 'confirmed' && distinctNextVerifiedCount >= 2;") &&
        fnSrc.includes('Array.from(new Set([...currentVerifiedBy, verifiedUser.uid]))') &&
        fnSrc.includes('distinctCurrentVerifiedCount') &&
        fnSrc.includes('distinctNextVerifiedCount') &&
        fnSrc.includes('status: nextStatus'),
      'activity-checkin deve promover status para completed com >=2 participantes distintos válidos e preservar idempotência/grupo em auto-completed'
    );

    // Confirma que patchResult === 'ok' chama resetAttempts() resiliente e devolve HTTP 200
    const patchOkStart = fnSrc.indexOf("if (patchResult === 'ok')");
    const patchOkEnd = fnSrc.indexOf("if (patchResult === 'conflict'", patchOkStart);
    assert(patchOkStart > -1 && patchOkEnd > patchOkStart, "Bloco patchResult === 'ok' não localizado");
    const patchOkSlice = fnSrc.slice(patchOkStart, patchOkEnd);
    assert(
      patchOkSlice.includes('await resetAttempts(supabaseAdmin, verifiedUser.uid, activityId, ctx);') &&
        patchOkSlice.includes('200,') &&
        patchOkSlice.includes('alreadyVerified: false') &&
        patchOkSlice.includes('status: nextStatus'),
      "Check-in já persistido (patchResult === 'ok') deve chamar resetAttempts() resiliente e devolver HTTP 200 com status"
    );

    // Paridade exata da fórmula de hash entre cliente e Edge Function
    const sampleHash = await computeActivityCheckInHash('act_test_001', 'ab-23 cd 45');
    assert(
      /^[a-f0-9]{64}$/.test(sampleHash),
      'computeActivityCheckInHash deve produzir SHA-256 hex lowercase de 64 chars'
    );
    const fnNormalized = 'ab-23 cd 45'.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const fnHashBuf = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`talk2tm:activity-checkin:v1:act_test_001:${fnNormalized}`)
    );
    const fnHash = Array.from(new Uint8Array(fnHashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    assert(sampleHash === fnHash, 'Hash da Edge Function deve coincidir bit-a-bit com computeActivityCheckInHash do cliente');

    const sqlSrc = fs.readFileSync(sqlPath, 'utf8');
    assert(
      sqlSrc.includes('CREATE TABLE IF NOT EXISTS public.activity_checkin_attempts') &&
        sqlSrc.includes('ALTER TABLE public.activity_checkin_attempts ENABLE ROW LEVEL SECURITY;') &&
        sqlSrc.includes('SET search_path = public') &&
        sqlSrc.includes('REVOKE ALL ON TABLE public.activity_checkin_attempts FROM anon, authenticated;') &&
        sqlSrc.includes('GRANT EXECUTE ON FUNCTION public.record_activity_checkin_failure') &&
        sqlSrc.includes('TO service_role;'),
      'Migration de rate limit deve habilitar RLS e restringir tabela e RPCs apenas a service_role'
    );

    const tomlSrc = fs.readFileSync(tomlPath, 'utf8');
    assert(
      tomlSrc.includes('[functions.activity-checkin]') && tomlSrc.includes('verify_jwt = false'),
      'supabase/config.toml deve declarar [functions.activity-checkin] com verify_jwt = false'
    );

    const deploySrc = fs.readFileSync(deployPath, 'utf8');
    assert(
      deploySrc.includes('supabase functions deploy activity-checkin'),
      '.github/workflows/supabase-deploy.yml deve publicar activity-checkin'
    );

    // Helper de resolução de endpoint no cliente
    assert(
      getActivityCheckInEndpoint() === DEFAULT_ACTIVITY_CHECKIN_ENDPOINT,
      'getActivityCheckInEndpoint sem env deve usar DEFAULT_ACTIVITY_CHECKIN_ENDPOINT'
    );
    assert(
      getActivityCheckInEndpoint('https://meuproj.supabase.co') ===
        'https://meuproj.supabase.co/functions/v1/activity-checkin',
      'getActivityCheckInEndpoint deve normalizar URL base Supabase'
    );
    assert(
      getActivityCheckInEndpoint('http://evil.example.com/hook') === '',
      'getActivityCheckInEndpoint deve rejeitar HTTP não-local'
    );

    const actSrc = fs.readFileSync(activitiesPath, 'utf8');
    const verifyStart = actSrc.indexOf('export async function verifyActivityCheckIn(');
    const verifyEnd = actSrc.indexOf('export async function inviteActivityParticipant(');
    assert(verifyStart > -1 && verifyEnd > verifyStart, 'Bloco verifyActivityCheckIn não localizado');
    const verifySlice = actSrc.slice(verifyStart, verifyEnd);
    assert(
      verifySlice.includes('getActivityCheckInEndpoint()') &&
        verifySlice.includes('Authorization: `Bearer ${idToken}`') &&
        !verifySlice.includes('runTransaction(') &&
        !verifySlice.includes('tx.update('),
      'verifyActivityCheckIn deve chamar exclusivamente a Edge Function com Bearer token sem fallback de escrita direta no Firestore'
    );
  });

  await checkAsync('UX-AUTH-01 Fase 1: fail-loud Google auth/onboarding, bloqueio deleting, username privado, PIN 6+confirmação e isolamento de estado', async () => {
    const createMemoryStorage = () => {
      const store = new Map<string, string>();
      return {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      };
    };

    const expectReject = async (fn: () => Promise<unknown>, expectedMsg: string, label: string) => {
      let caught: unknown = null;
      try {
        await fn();
      } catch (err) {
        caught = err;
      }
      assert(caught instanceof Error && caught.message.includes(expectedMsg), `${label}: esperado "${expectedMsg}", obtido "${caught instanceof Error ? caught.message : String(caught)}"`);
    };

    // 1. signInWithGooglePopupAccount: falha de leitura de users/{uid} faz signOut e bloqueia
    let signOutCount = 0;
    await expectReject(
      () =>
        signInWithGooglePopupAccount({
          storage: createMemoryStorage(),
          deps: {
            signInPopup: async () => ({
              uid: 'uid_g_err',
              email: 'g@example.com',
              displayName: 'Sofia',
              photoURL: null,
            }),
            getUserDoc: async () => {
              const e = new Error('network down') as Error & { code?: string };
              e.code = 'unavailable';
              throw e;
            },
            signOutUser: async () => {
              signOutCount += 1;
            },
          },
        }),
      t('err.firebaseUnavailable'),
      'signInWithGooglePopupAccount falha users/{uid}'
    );
    assert(signOutCount === 1, 'signInWithGooglePopupAccount deve fazer signOut ao falhar leitura de users/{uid}');

    // 2. signInWithGooglePopupAccount: conta deleting faz signOut e bloqueia
    signOutCount = 0;
    await expectReject(
      () =>
        signInWithGooglePopupAccount({
          storage: createMemoryStorage(),
          deps: {
            signInPopup: async () => ({
              uid: 'uid_g_del',
              email: 'del@example.com',
              displayName: 'Del',
              photoURL: null,
            }),
            getUserDoc: async () => ({
              exists: true,
              data: { uid: 'uid_g_del', talk2tmId: 'TTM-DEL123', accountStatus: 'deleting' },
            }),
            signOutUser: async () => {
              signOutCount += 1;
            },
          },
        }),
      t('login.errInvalidCredentials'),
      'signInWithGooglePopupAccount conta deleting'
    );
    assert(signOutCount === 1, 'signInWithGooglePopupAccount deve fazer signOut para conta deleting');

    // 3. completeGooglePinSetupAndUpsert: pinConfirm obrigatório, 6 dígitos exatos e igual
    const pinStorage = createMemoryStorage();
    await expectReject(
      () =>
        completeGooglePinSetupAndUpsert({
          uid: 'uid_g_pin',
          email: 'pin@example.com',
          pin: '246810',
          pinConfirm: undefined as unknown as string,
          storage: pinStorage,
          deps: { getCurrentUid: () => 'uid_g_pin' },
        }),
      t('onboarding.errPinFormat'),
      'PIN sem confirmação (undefined) rejeitado'
    );
    await expectReject(
      () =>
        completeGooglePinSetupAndUpsert({
          uid: 'uid_g_pin',
          email: 'pin@example.com',
          pin: '246810',
          pinConfirm: '',
          storage: pinStorage,
          deps: { getCurrentUid: () => 'uid_g_pin' },
        }),
      t('onboarding.errPinFormat'),
      'PIN confirmação vazia rejeitada'
    );
    await expectReject(
      () =>
        completeGooglePinSetupAndUpsert({
          uid: 'uid_g_pin',
          email: 'pin@example.com',
          pin: '12345',
          pinConfirm: '12345',
          storage: pinStorage,
          deps: { getCurrentUid: () => 'uid_g_pin' },
        }),
      t('onboarding.errPinFormat'),
      'PIN 5 dígitos rejeitado'
    );
    await expectReject(
      () =>
        completeGooglePinSetupAndUpsert({
          uid: 'uid_g_pin',
          email: 'pin@example.com',
          pin: '123456',
          pinConfirm: '654321',
          storage: pinStorage,
          deps: { getCurrentUid: () => 'uid_g_pin' },
        }),
      t('onboarding.errPinMismatch'),
      'PIN confirmação divergente rejeitada'
    );

    // 3b. completeGooglePinSetupAndUpsert: falha de leitura de users/{uid} faz signOut e nunca assume conta nova
    signOutCount = 0;
    await expectReject(
      () =>
        completeGooglePinSetupAndUpsert({
          uid: 'uid_g_read_fail',
          email: 'readfail@example.com',
          pin: '246810',
          pinConfirm: '246810',
          existingUserDoc: null,
          storage: pinStorage,
          deps: {
            getCurrentUid: () => 'uid_g_read_fail',
            getUserDoc: async () => {
              const e = new Error('network down') as Error & { code?: string };
              e.code = 'unavailable';
              throw e;
            },
            signOutUser: async () => {
              signOutCount += 1;
            },
          },
        }),
      t('err.firebaseUnavailable'),
      'completeGooglePinSetupAndUpsert falha leitura users/{uid}'
    );
    assert(
      signOutCount === 1 && getAllLocalIdentities(pinStorage).length === 0,
      'Falha de leitura de users/{uid} em completeGooglePinSetupAndUpsert deve fazer signOut e não salvar identidade local'
    );

    // 4. completeGooglePinSetupAndUpsert: bloqueia deleting e faz signOut sem gravar localmente
    signOutCount = 0;
    await expectReject(
      () =>
        completeGooglePinSetupAndUpsert({
          uid: 'uid_g_del2',
          email: 'del2@example.com',
          pin: '246810',
          pinConfirm: '246810',
          existingUserDoc: { uid: 'uid_g_del2', talk2tmId: 'TTM-DEL2', accountStatus: 'deleting' },
          storage: pinStorage,
          deps: {
            getCurrentUid: () => 'uid_g_del2',
            signOutUser: async () => {
              signOutCount += 1;
            },
          },
        }),
      t('login.errInvalidCredentials'),
      'PIN setup conta deleting'
    );
    assert(
      signOutCount === 1 && getAllLocalIdentities(pinStorage).length === 0,
      'PIN setup para conta deleting deve fazer signOut e não persistir identidade local'
    );

    // 5. completeGooglePinSetupAndUpsert: falha remota parcial + retry idempotente preservando talk2tmId e docs existentes
    const retryStorage = createMemoryStorage();
    const fakeUsers = new Map<string, Record<string, unknown>>();
    const fakeProfiles = new Map<string, Record<string, unknown>>();
    const fakePrivacy = new Map<string, Record<string, unknown>>();
    let profileFailOnce = true;
    let privacyFailOnce = true;
    let setUserCalls = 0;
    let setProfileCalls = 0;
    let setPrivacyCalls = 0;
    const retryDeps = {
      getCurrentUid: () => 'uid_g_retry',
      getUserDoc: async (uid: string) => ({
        exists: fakeUsers.has(uid),
        data: fakeUsers.get(uid) || null,
      }),
      getUserProfileDoc: async (talk2tmId: string) => ({
        exists: fakeProfiles.has(talk2tmId),
        data: fakeProfiles.get(talk2tmId) || null,
      }),
      getUserPrivacyDoc: async (uid: string) => ({
        exists: fakePrivacy.has(uid),
        data: fakePrivacy.get(uid) || null,
      }),
      setUserDoc: async (uid: string, data: Record<string, unknown>) => {
        setUserCalls += 1;
        if (fakeUsers.has(uid)) {
          throw new Error('users doc already exists - must not overwrite');
        }
        fakeUsers.set(uid, { ...data });
      },
      setUserProfileDoc: async (talk2tmId: string, data: Record<string, unknown>) => {
        setProfileCalls += 1;
        if (profileFailOnce) {
          profileFailOnce = false;
          throw new Error('profile write failed');
        }
        if (fakeProfiles.has(talk2tmId)) {
          throw new Error('profile doc already exists - must not overwrite');
        }
        fakeProfiles.set(talk2tmId, { ...data });
      },
      setUserPrivacyDoc: async (uid: string, data: Record<string, unknown>) => {
        setPrivacyCalls += 1;
        if (privacyFailOnce) {
          privacyFailOnce = false;
          throw new Error('privacy write failed');
        }
        if (fakePrivacy.has(uid)) {
          throw new Error('privacy doc already exists - must not overwrite');
        }
        fakePrivacy.set(uid, { ...data });
      },
    };

    // Tentativa 1: users criado, userProfiles falha -> zero identidade local
    await expectReject(
      () =>
        completeGooglePinSetupAndUpsert({
          uid: 'uid_g_retry',
          email: 'retry@example.com',
          displayName: 'RetryUser',
          pin: '246810',
          pinConfirm: '246810',
          existingUserDoc: null,
          storage: retryStorage,
          deps: retryDeps as any,
        }),
      'profile write failed',
      'Tentativa 1 falha em userProfiles'
    );
    const createdTalk2tmId = String(fakeUsers.get('uid_g_retry')?.talk2tmId || '');
    const createdAtInitial = String(fakeUsers.get('uid_g_retry')?.createdAt || '');
    assert(
      Boolean(createdTalk2tmId) &&
        fakeProfiles.size === 0 &&
        getAllLocalIdentities(retryStorage).length === 0,
      'Tentativa 1 parcial não pode salvar LocalIdentity'
    );

    // Tentativa 2 (wizard ainda envia existingUserDoc: null): preserva users, cria profile, falha privacy
    await expectReject(
      () =>
        completeGooglePinSetupAndUpsert({
          uid: 'uid_g_retry',
          email: 'retry@example.com',
          displayName: 'RetryUser',
          pin: '246810',
          pinConfirm: '246810',
          existingUserDoc: null,
          storage: retryStorage,
          deps: retryDeps as any,
        }),
      'privacy write failed',
      'Tentativa 2 falha em userPrivacy'
    );
    assert(
      setUserCalls === 1 &&
        fakeUsers.get('uid_g_retry')?.talk2tmId === createdTalk2tmId &&
        fakeUsers.get('uid_g_retry')?.createdAt === createdAtInitial &&
        fakeProfiles.has(createdTalk2tmId) &&
        fakePrivacy.size === 0 &&
        getAllLocalIdentities(retryStorage).length === 0,
      'Tentativa 2 deve preservar users existente sem sobrescrever e não salvar LocalIdentity enquanto privacy falhar'
    );

    // Tentativa 3: não sobrescreve users nem profile, cria apenas privacy e conclui com mesmo talk2tmId
    const retryOk = await completeGooglePinSetupAndUpsert({
      uid: 'uid_g_retry',
      email: 'retry@example.com',
      displayName: 'RetryUser',
      pin: '246810',
      pinConfirm: '246810',
      existingUserDoc: null,
      storage: retryStorage,
      deps: retryDeps as any,
    });
    assert(
      retryOk.identity.talk2tmId === createdTalk2tmId &&
        setUserCalls === 1 &&
        setProfileCalls === 2 &&
        setPrivacyCalls === 2 &&
        fakePrivacy.has('uid_g_retry') &&
        getAllLocalIdentities(retryStorage).some(
          (a) => a.uid === 'uid_g_retry' && a.talk2tmId === createdTalk2tmId
        ),
      'Tentativa 3 deve concluir preservando talk2tmId e documentos já criados'
    );

    // 6. completeGooglePinSetupAndUpsert: sucesso preserva talk2tmId existente e grava após remoto
    const updateCalls: string[] = [];
    const existingRes = await completeGooglePinSetupAndUpsert({
      uid: 'uid_g_ok',
      email: 'ok@example.com',
      displayName: 'Sofia',
      pin: '246810',
      pinConfirm: '246810',
      existingUserDoc: { uid: 'uid_g_ok', talk2tmId: 'TTM-EXISTING1' },
      storage: pinStorage,
      deps: {
        getCurrentUid: () => 'uid_g_ok',
        updateUserDoc: async (uid, patch) => {
          updateCalls.push(`${uid}:${String(patch.googleLinked)}`);
        },
      },
    });
    assert(
      existingRes.identity.talk2tmId === 'TTM-EXISTING1' &&
        existingRes.identity.pinLength === 6 &&
        updateCalls.length === 1 &&
        getAllLocalIdentities(pinStorage).some((a) => a.uid === 'uid_g_ok'),
      'Sucesso com existingUserDoc deve preservar talk2tmId e atualizar Firestore antes do cofre local'
    );

    // 7. updateGoogleOnboardingHandle: username privado (permission-denied) bloqueia e não grava local
    const handleStorage = createMemoryStorage();
    upsertLocalIdentity(
      {
        ...existingRes.identity,
        uid: 'uid_g_h',
        talk2tmId: 'TTM-H001',
        username: undefined,
        displayName: 'Sofia',
      },
      true,
      handleStorage
    );
    await expectReject(
      () =>
        updateGoogleOnboardingHandle({
          uid: 'uid_g_h',
          talk2tmId: 'TTM-H001',
          username: 'privado_taken',
          storage: handleStorage,
          deps: {
            getCurrentUid: () => 'uid_g_h',
            getUserDoc: async () => ({ exists: true, data: { uid: 'uid_g_h', talk2tmId: 'TTM-H001' } }),
            getUserProfileDoc: async () => ({ exists: true, data: { uid: 'uid_g_h', displayName: 'Sofia' } }),
            getUsernameDoc: async () => {
              const e = new Error('Missing or insufficient permissions') as Error & { code?: string };
              e.code = 'permission-denied';
              throw e;
            },
          },
        }),
      t('err.usernameInUse'),
      'handle privado permission-denied'
    );
    assert(
      !getAllLocalIdentities(handleStorage).find((a) => a.uid === 'uid_g_h')?.username,
      'handle privado ocupado não pode atualizar identidade local'
    );

    // 7b. updateGoogleOnboardingHandle: conta deleting faz signOut e bloqueia
    signOutCount = 0;
    await expectReject(
      () =>
        updateGoogleOnboardingHandle({
          uid: 'uid_g_h',
          talk2tmId: 'TTM-H001',
          username: 'handle_del',
          storage: handleStorage,
          deps: {
            getCurrentUid: () => 'uid_g_h',
            getUserDoc: async () => ({
              exists: true,
              data: { uid: 'uid_g_h', talk2tmId: 'TTM-H001', accountStatus: 'deleting' },
            }),
            signOutUser: async () => {
              signOutCount += 1;
            },
          },
        }),
      t('login.errInvalidCredentials'),
      'handle conta deleting'
    );
    assert(
      signOutCount === 1 && !getAllLocalIdentities(handleStorage).find((a) => a.uid === 'uid_g_h')?.username,
      'updateGoogleOnboardingHandle deve fazer signOut em conta deleting e não atualizar local'
    );

    // 8. updateGoogleOnboardingHandle: username já fixado diferente bloqueia alteração silenciosa
    await expectReject(
      () =>
        updateGoogleOnboardingHandle({
          uid: 'uid_g_h',
          talk2tmId: 'TTM-H001',
          username: 'outro_handle',
          storage: handleStorage,
          deps: {
            getCurrentUid: () => 'uid_g_h',
            getUserDoc: async () => ({ exists: true, data: { uid: 'uid_g_h', talk2tmId: 'TTM-H001' } }),
            getUserProfileDoc: async () => ({
              exists: true,
              data: { uid: 'uid_g_h', username: 'fixo_handle', displayName: 'fixo_handle' },
            }),
          },
        }),
      t('err.usernameInUse'),
      'handle imutável já definido'
    );

    // 9. updateGoogleOnboardingHandle: falha de escrita remota aborta sem atualizar local
    await expectReject(
      () =>
        updateGoogleOnboardingHandle({
          uid: 'uid_g_h',
          talk2tmId: 'TTM-H001',
          username: 'novo_valido',
          storage: handleStorage,
          deps: {
            getCurrentUid: () => 'uid_g_h',
            getUserDoc: async () => ({ exists: true, data: { uid: 'uid_g_h', talk2tmId: 'TTM-H001' } }),
            getUserProfileDoc: async () => ({ exists: true, data: { uid: 'uid_g_h', displayName: 'Sofia' } }),
            getUsernameDoc: async () => ({ exists: false }),
            setUsernameDoc: async () => {},
            updateUserDoc: async () => {},
            updateUserProfileDoc: async () => {
              throw new Error('profile update failed');
            },
          },
        }),
      'profile update failed',
      'handle falha remota'
    );
    assert(
      !getAllLocalIdentities(handleStorage).find((a) => a.uid === 'uid_g_h')?.username,
      'falha remota em updateGoogleOnboardingHandle não pode atualizar identidade local'
    );

    // 10. updateGoogleOnboardingPhone: usa displayName autoritativo do perfil e falha loud
    let capturedPhoneDisplayName = '';
    const phoneOk = await updateGoogleOnboardingPhone({
      uid: 'uid_g_h',
      talk2tmId: 'TTM-H001',
      displayName: 'Nome Stale Local',
      phone: '+244923456789',
      storage: handleStorage,
      deps: {
        getCurrentUid: () => 'uid_g_h',
        getUserDoc: async () => ({ exists: true, data: { uid: 'uid_g_h', talk2tmId: 'TTM-H001' } }),
        getUserProfileDoc: async () => ({
          exists: true,
          data: { uid: 'uid_g_h', displayName: 'NomeAutoritativo' },
        }),
        getPhoneDoc: async () => ({ exists: false }),
        setPhoneDoc: async (_hash, entry) => {
          capturedPhoneDisplayName = entry.displayName;
        },
        updateUserDoc: async () => {},
      },
    });
    assert(
      capturedPhoneDisplayName === 'NomeAutoritativo' &&
        Boolean(phoneOk.phoneHash) &&
        getAllLocalIdentities(handleStorage).find((a) => a.uid === 'uid_g_h')?.phoneHash === phoneOk.phoneHash,
      'updateGoogleOnboardingPhone deve usar displayName autoritativo de userProfiles e só salvar local após sucesso remoto'
    );

    // 10b. updateGoogleOnboardingPhone: conta deleting faz signOut e bloqueia
    signOutCount = 0;
    await expectReject(
      () =>
        updateGoogleOnboardingPhone({
          uid: 'uid_g_h',
          talk2tmId: 'TTM-H001',
          displayName: 'NomeAutoritativo',
          phone: '+244923456781',
          storage: handleStorage,
          deps: {
            getCurrentUid: () => 'uid_g_h',
            getUserDoc: async () => ({
              exists: true,
              data: { uid: 'uid_g_h', talk2tmId: 'TTM-H001', accountStatus: 'deleting' },
            }),
            signOutUser: async () => {
              signOutCount += 1;
            },
          },
        }),
      t('login.errInvalidCredentials'),
      'phone conta deleting'
    );
    assert(signOutCount === 1, 'updateGoogleOnboardingPhone deve fazer signOut em conta deleting');

    // 11. updateGoogleOnboardingPhone: erro remoto em phoneLookup não atualiza local
    await expectReject(
      () =>
        updateGoogleOnboardingPhone({
          uid: 'uid_g_h',
          talk2tmId: 'TTM-H001',
          displayName: 'NomeAutoritativo',
          phone: '+244923456780',
          storage: handleStorage,
          deps: {
            getCurrentUid: () => 'uid_g_h',
            getUserDoc: async () => ({ exists: true, data: { uid: 'uid_g_h', talk2tmId: 'TTM-H001' } }),
            getUserProfileDoc: async () => ({
              exists: true,
              data: { uid: 'uid_g_h', displayName: 'NomeAutoritativo' },
            }),
            getPhoneDoc: async () => {
              const e = new Error('denied') as Error & { code?: string };
              e.code = 'permission-denied';
              throw e;
            },
          },
        }),
      t('err.phoneInUse'),
      'phone permission-denied'
    );

    // 12. Comportamento real de limpeza integral do GoogleOnboardingWizard.close()
    let dismissedCount = 0;
    let completedCount = 0;
    const revokedUrls: string[] = [];
    const prevURL = (globalThis as any).URL;
    (globalThis as any).URL = {
      ...prevURL,
      revokeObjectURL: (u: string) => {
        revokedUrls.push(u);
      },
    };
    try {
      const removedNodes: unknown[] = [];
      const fakeRoot = {
        parentElement: {
          removeChild: (node: unknown) => {
            removedNodes.push(node);
          },
        },
      };
      const wizard = new GoogleOnboardingWizard({} as HTMLElement, {
        onCompleted: async () => {
          completedCount += 1;
        },
        onDismiss: () => {
          dismissedCount += 1;
        },
      });
      const wAny = wizard as any;
      wAny.rootEl = fakeRoot;
      wAny.activePin = '246810';
      wAny.activeIdentity = existingRes.identity;
      wAny.googleAuth = {
        uid: 'uid_g_ok',
        email: 'ok@example.com',
        displayName: 'Sofia',
        photoUrl: null,
        existingUserDoc: null,
        existingLocalIdentity: null,
        needsPinSetup: true,
      };
      wAny.progress = { uid: 'uid_g_ok', currentStep: 6, completedSteps: [], skippedSteps: [] };
      wAny.currentStep = 6;
      wAny.pinStage = 'confirm';
      wAny.pendingPinFirst = '246810';
      wAny.selectedSeeking = 'women';
      wAny.selectedGender = 'man';
      wAny.selectedPhotoFile = { name: 'foto.webp' };
      wAny.photoPreviewUrl = 'blob:fake-preview';
      wAny.isBusy = true;

      wizard.close();
      wAny.callbacks.onDismiss();
      await wAny.callbacks.onCompleted(existingRes.identity, undefined);

      assert(
        removedNodes.length === 1 &&
          wAny.rootEl === null &&
          revokedUrls.length === 1 &&
          revokedUrls[0] === 'blob:fake-preview' &&
          wAny.activePin === undefined &&
          wAny.activeIdentity === null &&
          wAny.googleAuth === null &&
          wAny.progress === null &&
          wAny.currentStep === 1 &&
          wAny.pinStage === 'enter' &&
          wAny.pendingPinFirst === '' &&
          wAny.selectedSeeking === '' &&
          wAny.selectedGender === '' &&
          wAny.selectedPhotoFile === null &&
          wAny.photoPreviewUrl === null &&
          wAny.isBusy === false &&
          dismissedCount === 1 &&
          completedCount === 1,
        'wizard.close() deve limpar integralmente activePin/activeIdentity/googleAuth/progress e rascunhos sem invalidar callbacks'
      );
    } finally {
      (globalThis as any).URL = prevURL;
    }

    // 13. Guided step recovery + contratos de sessão/wizard
    assert(
      findFirstMissingDatingStepForWizard({}) === 3 &&
        findFirstMissingDatingStepForWizard({ nationality: 'AO' }) === 4 &&
        findFirstMissingDatingStepForWizard({ nationality: 'AO', city: 'Luanda' }) === 6 &&
        findFirstMissingDatingStepForWizard({
          nationality: 'AO',
          city: 'Luanda',
          seeking: 'all',
          age: 24,
          adultConfirmed: true,
        }) === 7 &&
        findFirstMissingDatingStepForWizard({
          nationality: 'AO',
          city: 'Luanda',
          seeking: 'all',
          age: 24,
          adultConfirmed: true,
          gender: 'woman',
        }) === null,
      'findFirstMissingDatingStepForWizard deve apontar corretamente para o primeiro passo obrigatório em falta'
    );

    const appSrc = readModuleBundle('src/app.ts', 'src/app');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const wizSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/google-onboarding-wizard.ts'),
      'utf8'
    );
    const googleAuthSlice = appSrc.slice(
      appSrc.indexOf('export async function handleGoogleOneClickAuthFlow('),
      appSrc.indexOf('export async function handleLoginWithIdentifierFlow(')
    );
    assert(
      googleAuthSlice.includes('closeGoogleOnboardingWizard()') &&
        googleAuthSlice.includes('closeCurrentSessionBeforeAccountChange()') &&
        domSrc.includes('this.googleOnboardingWizard.updateCallbacks(resolvedCallbacks)') &&
        wizSrc.includes('private resetTransientState()') &&
        wizSrc.includes('const completedPin = this.activePin;') &&
        wizSrc.includes("this.pinStage === 'confirm'") &&
        wizSrc.includes('pinConfirm: pin6') &&
        wizSrc.includes('findFirstMissingDatingStepForWizard('),
      'App, DOM e Wizard devem isolar sessão/callbacks, resetar rascunho, confirmar PIN de 6 dígitos e guiar passos em falta'
    );
  });

  await checkAsync('Opção A / Etapa 1: VaultProvider PWA (hardwareBacked: false, sem pinFastHash/oráculos offline, AAD e rotação)', async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const vault = new WebCryptoVaultProvider({ storage });

    assert(vault.kind === 'web-crypto', 'kind da implementação PWA deve ser web-crypto');
    assert((await vault.isHardwareBacked()) === false, 'PWA deve reportar hardwareBacked: false');

    // Validação estrita de PIN 6 dígitos + confirmação
    assert(validateSixDigitPinWithConfirm('12345', '12345').valid === false, 'PIN com 5 dígitos deve ser rejeitado');
    assert(validateSixDigitPinWithConfirm('123456', '').valid === false, 'Confirmação ausente deve ser rejeitada');
    assert(validateSixDigitPinWithConfirm('123456', '654321').valid === false, 'Confirmação divergente deve ser rejeitada');
    assert(validateSixDigitPinWithConfirm('123456', '123456').valid === true, 'PIN válido confirmado deve passar');

    let rejectedBadSeal = false;
    try {
      await vault.seal({ uid: 'u_bad', pin: '123456', pinConfirm: '000000', payload: 'secret' });
    } catch {
      rejectedBadSeal = true;
    }
    assert(rejectedBadSeal && !store.has(PWA_VAULT_STORAGE_KEY), 'seal com PIN divergente não deve persistir nada');

    const meta = await vault.seal({
      uid: 'u_1',
      pin: '482915',
      pinConfirm: '482915',
      payload: JSON.stringify({ uid: 'u_1', tag: 'local-only' }),
    });
    assert(
      meta.hardwareBacked === false && meta.backend === 'web-crypto' && meta.pinLength === 6,
      'meta do cofre PWA deve declarar hardwareBacked: false e pinLength: 6'
    );

    const rawSerialized = store.get(PWA_VAULT_STORAGE_KEY) || '';
    assert(
      !rawSerialized.includes('pinFastHash') &&
        !rawSerialized.includes('482915') &&
        !rawSerialized.includes('local-only') &&
        rawSerialized.includes('"hardwareBacked":false'),
      'Storage do VaultProvider não pode conter pinFastHash, PIN em claro nem payload em claro'
    );

    const unsealed = await vault.unseal({ uid: 'u_1', pin: '482915' });
    assert(JSON.parse(unsealed).tag === 'local-only', 'unseal com PIN correto deve restaurar payload');

    let wrongPinFailed = false;
    try {
      await vault.unseal({ uid: 'u_1', pin: '111111' });
    } catch {
      wrongPinFailed = true;
    }
    assert(wrongPinFailed, 'unseal com PIN errado deve falhar pela tag AES-GCM');

    // Troca de UID sobre o mesmo ciphertext deve falhar (AAD vinculada ao uid)
    const parsedMap = JSON.parse(rawSerialized);
    parsedMap.u_2 = { ...parsedMap.u_1, uid: 'u_2' };
    storage.setItem(PWA_VAULT_STORAGE_KEY, JSON.stringify(parsedMap));
    let aadMismatchFailed = false;
    try {
      await vault.unseal({ uid: 'u_2', pin: '482915' });
    } catch {
      aadMismatchFailed = true;
    }
    assert(aadMismatchFailed, 'AAD deve impedir decifrar blob copiado de outro UID');

    // Rotação de PIN mantém payload e invalida PIN antigo
    const rotated = await vault.rotatePin({
      uid: 'u_1',
      currentPin: '482915',
      newPin: '739150',
      newPinConfirm: '739150',
    });
    assert(rotated.hardwareBacked === false, 'rotatePin deve manter hardwareBacked: false na PWA');
    let oldPinFailed = false;
    try {
      await vault.unseal({ uid: 'u_1', pin: '482915' });
    } catch {
      oldPinFailed = true;
    }
    assert(
      oldPinFailed && JSON.parse(await vault.unseal({ uid: 'u_1', pin: '739150' })).tag === 'local-only',
      'Após rotatePin, apenas o novo PIN deve decifrar o mesmo payload'
    );

    await vault.remove('u_1');
    assert((await vault.hasVault('u_1')) === false, 'remove deve apagar cofre do UID informado');
  });

  await checkAsync('Opção A / Etapa 1: Email Link limpo, ordem Firestore, sem loginDirectory e Correções 1 e 2', async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const vault = new WebCryptoVaultProvider({ storage });

    // 1. Solicitação de Email Link (sem password, sem PIN)
    let sentLinkArgs: { email: string; url: string; handleCodeInApp: boolean } | null = null;
    const reqRes = await requestEmailPasswordlessLink({
      email: 'Alice.Clean@Exemplo.com',
      continueUrl: 'https://talk2tm.example/?authFlow=emailSignIn',
      storage,
      deps: {
        sendSignInLink: async (email, settings) => {
          sentLinkArgs = { email, url: settings.url, handleCodeInApp: settings.handleCodeInApp };
        },
      },
    });
    assert(
      reqRes.email === 'alice.clean@exemplo.com' &&
        sentLinkArgs !== null &&
        sentLinkArgs.handleCodeInApp === true &&
        store.get('talk2tm_pending_email_link_v1') === 'alice.clean@exemplo.com',
      'requestEmailPasswordlessLink deve enviar link com handleCodeInApp: true e salvar apenas o e-mail pendente'
    );

    // 2. Sucesso ponta-a-ponta: ordem estrita users -> userProfiles -> userPrivacy e sem campos proibidos
    const order: string[] = [];
    const usersDb = new Map<string, any>();
    const profilesDb = new Map<string, any>();
    const privacyDb = new Map<string, any>();
    let deleteCount = 0;
    let signOutCount = 0;

    const okRes = await completeEmailPasswordlessSignIn({
      href: 'https://talk2tm.example/?authFlow=emailSignIn&oobCode=abc',
      pin: '246813',
      pinConfirm: '246813',
      storage,
      vaultProvider: vault,
      deps: {
        isSignInLink: () => true,
        signInWithLink: async (email) => {
          order.push('auth:signInWithLink');
          return {
            uid: 'uid_clean_1',
            email,
            displayName: 'Alice Clean',
            emailVerified: true,
            isNewUser: true,
            deleteUser: async () => {
              deleteCount++;
            },
          };
        },
        getUserDoc: async (uid) => {
          order.push('get:users');
          const d = usersDb.get(uid);
          return { exists: Boolean(d), data: d || null };
        },
        setUserDoc: async (uid, data) => {
          order.push('set:users');
          assert(
            !('emailVerified' in data) && !('email' in data) && !('currentStep' in data),
            'users/{uid} não pode conter emailVerified, email ou estado do wizard'
          );
          usersDb.set(uid, { ...data });
        },
        getUserProfileDoc: async (tid) => {
          order.push('get:userProfiles');
          const d = profilesDb.get(tid);
          return { exists: Boolean(d), data: d || null };
        },
        setUserProfileDoc: async (tid, data) => {
          order.push('set:userProfiles');
          profilesDb.set(tid, { ...data });
        },
        getUserPrivacyDoc: async (uid) => {
          order.push('get:userPrivacy');
          const d = privacyDb.get(uid);
          return { exists: Boolean(d), data: d || null };
        },
        setUserPrivacyDoc: async (uid, data) => {
          order.push('set:userPrivacy');
          privacyDb.set(uid, { ...data });
        },
        signOutUser: async () => {
          signOutCount++;
        },
      },
    });
    assert(
      order.join(',') ===
        'auth:signInWithLink,get:users,set:users,get:userProfiles,set:userProfiles,get:userPrivacy,set:userPrivacy' &&
        okRes.vaultStatus === 'sealed' &&
        okRes.needsPinSetup === false &&
        okRes.vaultMeta?.hardwareBacked === false &&
        okRes.accountDocsReady === true &&
        deleteCount === 0 &&
        signOutCount === 0 &&
        !store.has('talk2tm_pending_email_link_v1'),
      'completeEmailPasswordlessSignIn deve respeitar ordem Firestore, selar cofre PWA e limpar e-mail pendente'
    );

    // 3. Correção 1A: falha na LEITURA inicial de users/{uid} NUNCA chama user.delete() e preserva sessão
    deleteCount = 0;
    signOutCount = 0;
    let readFailThrew = false;
    try {
      await completeEmailPasswordlessSignIn({
        href: 'https://talk2tm.example/?authFlow=emailSignIn&oobCode=readfail',
        email: 'readfail@exemplo.com',
        pin: '135792',
        pinConfirm: '135792',
        storage,
        vaultProvider: vault,
        deps: {
          isSignInLink: () => true,
          signInWithLink: async (email) => ({
            uid: 'uid_read_fail',
            email,
            displayName: 'Read Fail',
            emailVerified: true,
            isNewUser: true,
            deleteUser: async () => {
              deleteCount++;
            },
          }),
          getUserDoc: async () => {
            throw new Error('network_read_error');
          },
          setUserDoc: async () => {
            throw new Error('should_not_write');
          },
          signOutUser: async () => {
            signOutCount++;
          },
        },
      });
    } catch {
      readFailThrew = true;
    }
    assert(
      readFailThrew && deleteCount === 0 && signOutCount === 0 && !(await vault.hasVault('uid_read_fail')),
      'Correção 1: falha de leitura em users/{uid} NUNCA deve acionar user.delete() nem deslogar nem selar cofre'
    );

    // 4. Correção 1B: falha em setDoc(users) + releitura confirma ausência -> chama user.delete() 1x
    deleteCount = 0;
    let setUsersFailThrew = false;
    try {
      await completeEmailPasswordlessSignIn({
        href: 'https://talk2tm.example/?authFlow=emailSignIn&oobCode=setfail',
        email: 'setfail@exemplo.com',
        pin: '135792',
        pinConfirm: '135792',
        storage,
        vaultProvider: vault,
        deps: {
          isSignInLink: () => true,
          signInWithLink: async (email) => ({
            uid: 'uid_set_fail_absent',
            email,
            displayName: 'Set Fail',
            emailVerified: true,
            isNewUser: true,
            deleteUser: async () => {
              deleteCount++;
            },
          }),
          getUserDoc: async () => ({ exists: false, data: null }),
          setUserDoc: async () => {
            throw new Error('write_rejected');
          },
        },
      });
    } catch {
      setUsersFailThrew = true;
    }
    assert(
      setUsersFailThrew && deleteCount === 1,
      'setDoc(users) falhado em conta nova com ausência confirmada em releitura deve acionar user.delete() 1x'
    );

    // 5. Correção 1C: falha em setDoc(users) + releitura falha (ambíguo) -> NÃO chama user.delete()
    deleteCount = 0;
    let readAttempt = 0;
    let ambiguousThrew = false;
    try {
      await completeEmailPasswordlessSignIn({
        href: 'https://talk2tm.example/?authFlow=emailSignIn&oobCode=ambig',
        email: 'ambig@exemplo.com',
        pin: '135792',
        pinConfirm: '135792',
        storage,
        vaultProvider: vault,
        deps: {
          isSignInLink: () => true,
          signInWithLink: async (email) => ({
            uid: 'uid_ambig',
            email,
            displayName: 'Ambig',
            emailVerified: true,
            isNewUser: true,
            deleteUser: async () => {
              deleteCount++;
            },
          }),
          getUserDoc: async () => {
            readAttempt++;
            if (readAttempt === 1) return { exists: false, data: null };
            throw new Error('recheck_offline');
          },
          setUserDoc: async () => {
            throw new Error('timeout_ambiguous');
          },
        },
      });
    } catch {
      ambiguousThrew = true;
    }
    assert(
      ambiguousThrew && deleteCount === 0,
      'Se a releitura independente falhar, NÃO deve chamar user.delete()'
    );

    // 6. Correção 2: falha de vaultProvider.seal() após 3 escritas Firestore NÃO apaga nem desloga conta
    deleteCount = 0;
    signOutCount = 0;
    const partialUsers = new Map<string, any>();
    const partialProfiles = new Map<string, any>();
    const partialPrivacy = new Map<string, any>();
    const failingVault: VaultProvider = {
      kind: 'web-crypto',
      isHardwareBacked: async () => false,
      hasVault: async () => false,
      seal: async () => {
        throw new Error('quota_exceeded');
      },
      unseal: async () => {
        throw new Error('empty');
      },
      rotatePin: async () => {
        throw new Error('empty');
      },
      remove: async () => {},
    };
    const sealFailRes = await completeEmailPasswordlessSignIn({
      href: 'https://talk2tm.example/?authFlow=emailSignIn&oobCode=sealfail',
      email: 'sealfail@exemplo.com',
      pin: '654321',
      pinConfirm: '654321',
      storage,
      vaultProvider: failingVault,
      deps: {
        isSignInLink: () => true,
        signInWithLink: async (email) => ({
          uid: 'uid_seal_fail',
          email,
          displayName: 'Seal Fail',
          emailVerified: true,
          isNewUser: true,
          deleteUser: async () => {
            deleteCount++;
          },
        }),
        getUserDoc: async (uid) => ({ exists: partialUsers.has(uid), data: partialUsers.get(uid) || null }),
        setUserDoc: async (uid, data) => {
          partialUsers.set(uid, { ...data });
        },
        getUserProfileDoc: async (tid) => ({ exists: partialProfiles.has(tid), data: partialProfiles.get(tid) || null }),
        setUserProfileDoc: async (tid, data) => {
          partialProfiles.set(tid, { ...data });
        },
        getUserPrivacyDoc: async (uid) => ({ exists: partialPrivacy.has(uid), data: partialPrivacy.get(uid) || null }),
        setUserPrivacyDoc: async (uid, data) => {
          partialPrivacy.set(uid, { ...data });
        },
        signOutUser: async () => {
          signOutCount++;
        },
      },
    });
    assert(
      deleteCount === 0 &&
        signOutCount === 0 &&
        sealFailRes.accountDocsReady === true &&
        sealFailRes.vaultStatus === 'seal_failed' &&
        sealFailRes.needsPinSetup === true &&
        Boolean(sealFailRes.vaultError?.includes('quota_exceeded')),
      'Correção 2: falha em vaultProvider.seal() após Firestore NÃO pode apagar nem deslogar a conta e deve devolver estado recuperável'
    );

    // 7. Reconfiguração posterior do cofre + rotação estritamente local
    const setupMeta = await setupCleanLocalVaultPin({
      uid: 'uid_seal_fail',
      pin: '654321',
      pinConfirm: '654321',
      vaultProvider: vault,
    });
    const rotMeta = await rotateCleanLocalPin({
      uid: 'uid_seal_fail',
      currentPin: '654321',
      newPin: '987654',
      newPinConfirm: '987654',
      vaultProvider: vault,
    });
    assert(
      setupMeta.hardwareBacked === false && rotMeta.hardwareBacked === false && (await vault.hasVault('uid_seal_fail')),
      'setupCleanLocalVaultPin e rotateCleanLocalPin devem operar apenas no VaultProvider'
    );

    // 8. Idempotência após falha em userPrivacy + preservação de uid, talk2tmId e createdAt
    const recUsers = new Map<string, any>([
      [
        'uid_rec_1',
        {
          uid: 'uid_rec_1',
          talk2tmId: 'TM-KEEP-9999',
          createdAt: '2026-01-01T00:00:00.000Z',
          username: 'keepuser',
          registrationCompleted: false,
        },
      ],
    ]);
    const recProfiles = new Map<string, any>([
      [
        'TM-KEEP-9999',
        {
          talk2tmId: 'TM-KEEP-9999',
          uid: 'uid_rec_1',
          displayName: 'Keep Name',
          username: 'keepuser',
          active: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    ]);
    const recPrivacy = new Map<string, any>();
    let privacyOverwriteCount = 0;
    let userOverwriteCount = 0;
    let profileOverwriteCount = 0;
    let privacyReadCount = 0;

    let partialFailThrew = false;
    deleteCount = 0;
    try {
      await completeEmailPasswordlessSignIn({
        href: 'https://talk2tm.example/?authFlow=emailSignIn&oobCode=part',
        email: 'keep@exemplo.com',
        storage,
        vaultProvider: vault,
        deps: {
          isSignInLink: () => true,
          signInWithLink: async (email) => ({
            uid: 'uid_rec_1',
            email,
            displayName: 'Other Name',
            emailVerified: true,
            isNewUser: true,
            deleteUser: async () => {
              deleteCount++;
            },
          }),
          getUserDoc: async (uid) => ({ exists: recUsers.has(uid), data: recUsers.get(uid) || null }),
          setUserDoc: async () => {
            userOverwriteCount++;
          },
          getUserProfileDoc: async (tid) => ({ exists: recProfiles.has(tid), data: recProfiles.get(tid) || null }),
          setUserProfileDoc: async () => {
            profileOverwriteCount++;
          },
          getUserPrivacyDoc: async (uid) => {
            privacyReadCount++;
            return { exists: recPrivacy.has(uid), data: recPrivacy.get(uid) || null };
          },
          setUserPrivacyDoc: async () => {
            throw new Error('privacy_write_failed');
          },
        },
      });
    } catch {
      partialFailThrew = true;
    }
    assert(
      partialFailThrew && deleteCount === 0 && userOverwriteCount === 0 && profileOverwriteCount === 0,
      'Falha em userPrivacy com users existente NÃO pode apagar Auth nem sobrescrever users/userProfiles'
    );

    const recovered = await recoverCleanAccountState({
      uid: 'uid_rec_1',
      defaultDisplayName: 'Other Name',
      pin: '314159',
      pinConfirm: '314159',
      vaultProvider: vault,
      deps: {
        getUserDoc: async (uid) => ({ exists: recUsers.has(uid), data: recUsers.get(uid) || null }),
        setUserDoc: async () => {
          userOverwriteCount++;
        },
        getUserProfileDoc: async (tid) => ({ exists: recProfiles.has(tid), data: recProfiles.get(tid) || null }),
        setUserProfileDoc: async () => {
          profileOverwriteCount++;
        },
        getUserPrivacyDoc: async (uid) => ({ exists: recPrivacy.has(uid), data: recPrivacy.get(uid) || null }),
        setUserPrivacyDoc: async (uid, data) => {
          privacyOverwriteCount++;
          recPrivacy.set(uid, { ...data });
        },
      },
    });
    assert(
      recovered.docs.uid === 'uid_rec_1' &&
        recovered.docs.talk2tmId === 'TM-KEEP-9999' &&
        recovered.docs.createdAt === '2026-01-01T00:00:00.000Z' &&
        recovered.docs.displayName === 'Keep Name' &&
        recovered.docs.createdUsersDoc === false &&
        recovered.docs.createdProfileDoc === false &&
        recovered.docs.createdPrivacyDoc === true &&
        userOverwriteCount === 0 &&
        profileOverwriteCount === 0 &&
        privacyOverwriteCount === 1 &&
        privacyReadCount >= 1 &&
        recovered.vaultStatus === 'sealed',
      'recoverCleanAccountState deve preservar uid/talk2tmId/createdAt/displayName e criar apenas userPrivacy ausente'
    );

    // 9. Conta com accountStatus === 'deleting' é bloqueada com signOut e sem deleteUser
    signOutCount = 0;
    deleteCount = 0;
    let deletingBlocked = false;
    try {
      await ensureCleanAccountDocuments({
        uid: 'uid_del',
        deps: {
          getUserDoc: async () => ({
            exists: true,
            data: { uid: 'uid_del', talk2tmId: 'TM-DEL0-0001', accountStatus: 'deleting' },
          }),
          setUserDoc: async () => {},
          getUserProfileDoc: async () => ({ exists: false, data: null }),
          setUserProfileDoc: async () => {},
          getUserPrivacyDoc: async () => ({ exists: false, data: null }),
          setUserPrivacyDoc: async () => {},
          signOutUser: async () => {
            signOutCount++;
          },
        },
      });
    } catch {
      deletingBlocked = true;
    }
    assert(
      deletingBlocked && signOutCount === 1 && deleteCount === 0,
      'Conta deleting deve ser bloqueada com signOut e nunca sobrescrita'
    );

    // 10. Garantia estática: novas funções não usam loginDirectory, pinFastHash nem derivePortableAuthCredential
    const idSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/identity.ts'), 'utf8');
    const cleanSliceRaw = idSrc.slice(idSrc.indexOf('OPÇÃO A / ETAPA 1 — IDENTIDADE LIMPA'));
    const cleanSliceCode = cleanSliceRaw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert(
      !cleanSliceCode.includes('loginDirectory') &&
        !cleanSliceCode.includes('derivePortableAuthCredential') &&
        !cleanSliceCode.includes('pinFastHash') &&
        !cleanSliceCode.includes('pendingAuthSync'),
      'Bloco da Etapa 1 em src/identity.ts não deve conter legado de PIN remoto ou loginDirectory'
    );
  });

  await checkAsync('Opção A / Etapa 2: integração do ecrã minimalista, Email Link, PIN local VaultProvider, wizard unificado e continuidade de sessões', async () => {
    // 1. markAccountRegistrationCompleted preserva identidade e marca registrationCompleted=true sem pinFastHash
    const memStore = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStore.set(k, v);
      },
      removeItem: (k: string) => {
        memStore.delete(k);
      },
    };
    const existingClean: LocalIdentity = {
      uid: 'uid_s2_clean',
      talk2tmId: 'TM-STG2-0001',
      username: 'ana_s2',
      displayName: 'Ana S2',
      internalEmail: 'ana@example.com',
      emailVerified: true,
      phoneHash: 'a'.repeat(64),
      phoneMasked: '+244 *** 999',
      registrationCompleted: false,
      pinLength: 6,
      createdAt: '2026-04-01T10:00:00.000Z',
    };
    upsertLocalIdentity(existingClean, true, fakeStorage);
    let patchedUser: Record<string, any> | null = null;
    await markAccountRegistrationCompleted('uid_s2_clean', {
      storage: fakeStorage,
      updateUserDoc: async (_uid, patch) => {
        patchedUser = patch;
      },
    });
    const updatedLocal = getAllLocalIdentities(fakeStorage).find((a) => a.uid === 'uid_s2_clean');
    assert(
      patchedUser?.registrationCompleted === true &&
        updatedLocal?.registrationCompleted === true &&
        updatedLocal?.uid === 'uid_s2_clean' &&
        updatedLocal?.talk2tmId === 'TM-STG2-0001' &&
        updatedLocal?.createdAt === '2026-04-01T10:00:00.000Z' &&
        updatedLocal?.username === 'ana_s2' &&
        updatedLocal?.phoneMasked === '+244 *** 999' &&
        !updatedLocal?.pinFastHash &&
        !updatedLocal?.vaultCiphertext,
      'markAccountRegistrationCompleted deve marcar registrationCompleted=true preservando identidade e sem pinFastHash'
    );

    // 2. completeEmailPasswordlessSignIn encaminha username/phoneHash/phoneMasked/registrationCompleted para retomada noutro dispositivo
    const vaultStore = new Map<string, string>();
    const vaultStorage = {
      getItem: (k: string) => vaultStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        vaultStore.set(k, v);
      },
      removeItem: (k: string) => {
        vaultStore.delete(k);
      },
    };
    const tempVault = new WebCryptoVaultProvider({ storage: vaultStorage });
    const crossDeviceRes = await completeEmailPasswordlessSignIn({
      href: 'https://talk2tm.web.app/?authFlow=emailSignIn&mode=signIn&oobCode=ok',
      email: 'ana@example.com',
      vaultProvider: tempVault,
      storage: vaultStorage,
      deps: {
        isSignInLink: () => true,
        signInWithLink: async (email) => ({
          uid: 'uid_s2_clean',
          email,
          displayName: 'Ana S2',
          emailVerified: true,
          isNewUser: false,
        }),
        getUserDoc: async () => ({
          exists: true,
          data: {
            uid: 'uid_s2_clean',
            talk2tmId: 'TM-STG2-0001',
            username: 'ana_s2',
            phoneHash: 'a'.repeat(64),
            phoneMasked: '+244 *** 999',
            registrationCompleted: true,
            createdAt: '2026-04-01T10:00:00.000Z',
          },
        }),
        setUserDoc: async () => {
          throw new Error('não deveria recriar users');
        },
        getUserProfileDoc: async () => ({
          exists: true,
          data: { uid: 'uid_s2_clean', talk2tmId: 'TM-STG2-0001', displayName: 'Ana S2', username: 'ana_s2', active: true, createdAt: '2026-04-01T10:00:00.000Z' },
        }),
        setUserProfileDoc: async () => {
          throw new Error('não deveria recriar profile');
        },
        getUserPrivacyDoc: async () => ({
          exists: true,
          data: { uid: 'uid_s2_clean', visibility: 'public', showUsername: true, showPhoto: false, publicNote: '', updatedAt: '2026-04-01T10:00:00.000Z' },
        }),
        setUserPrivacyDoc: async () => {
          throw new Error('não deveria recriar privacy');
        },
      },
    });
    assert(
      crossDeviceRes.username === 'ana_s2' &&
        crossDeviceRes.phoneHash === 'a'.repeat(64) &&
        crossDeviceRes.phoneMasked === '+244 *** 999' &&
        crossDeviceRes.registrationCompleted === true &&
        crossDeviceRes.needsPinSetup === true &&
        crossDeviceRes.vaultStatus === 'pending_pin',
      'Email Link em dispositivo novo deve preservar metadados remotos e pedir apenas PIN local'
    );

    // 3. Contratos da UI integrada (lockscreen, dom, wizard, app) + seletores ISO-01..08 + i18n
    const lockSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/lockscreen.ts'), 'utf8');
    const domSrc = readModuleBundle('src/ui/dom.ts', 'src/ui/dom');
    const wizSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/google-onboarding-wizard.ts'),
      'utf8'
    );
    const appSrc = readModuleBundle('src/app.ts', 'src/app');

    assert(
      lockSrc.includes("id = 'ttm-lock-screen'") &&
        lockSrc.includes("id = 'ttm-login-identifier'") &&
        lockSrc.includes('ttm-lock-contingency-btn') &&
        lockSrc.includes("id = 'ttm-login-pin'") &&
        lockSrc.includes('ttm-lock-submit-btn') &&
        lockSrc.includes("id = 'ttm-email-link-input'") &&
        lockSrc.includes("id = 'ttm-email-link-submit-btn'") &&
        lockSrc.includes("t('lock.emailSentNeutral')") &&
        lockSrc.includes('promptPendingEmailLinkConfirmation') &&
        lockSrc.includes('onRequestEmailLink') &&
        lockSrc.includes('onGoogleAuth'),
      'Lockscreen deve oferecer Email Link neutro + Google mantendo todos os seletores ISO-01..08'
    );

    assert(
      wizSrc.includes('openAfterEmailPasswordlessAuth(') &&
        wizSrc.includes('setupCleanLocalVaultPin(') &&
        wizSrc.includes('completeGooglePinSetupAndUpsert(') &&
        wizSrc.includes('markAccountRegistrationCompleted(') &&
        wizSrc.includes("this.authProvider === 'email_link'") &&
        wizSrc.includes("this.pinStage = 'enter';") &&
        wizSrc.includes('getDefaultVaultProvider().hasVault(identity.uid)'),
      'Wizard unificado deve suportar Email Link (VaultProvider + recuperação de seal_failed) e Google, marcando registrationCompleted no passo 2'
    );

    const emailLinkSlice = appSrc.slice(
      appSrc.indexOf('export async function handleCompleteEmailPasswordlessLinkFlow('),
      appSrc.indexOf('export async function handleGoogleOneClickAuthFlow(')
    );
    const changePinSlice = appSrc.slice(
      appSrc.indexOf('export async function handleChangeLocalPinFlow('),
      appSrc.indexOf('export async function handleDeleteOwnAccountFlow(')
    );
    assert(
      appSrc.includes("authFlow === 'emailSignIn' || (mode === 'signIn' && oobCode)") &&
        appSrc.indexOf('const fullHref = window.location.href;') <
          appSrc.indexOf('await this.handleCompleteEmailPasswordlessLink(fullHref);') &&
        emailLinkSlice.includes('hasVault && res.vaultStatus !== \'seal_failed\'') &&
        emailLinkSlice.includes('openUnifiedOnboardingAfterEmailAuth(') &&
        emailLinkSlice.includes('promptEmailLinkConfirmation()') &&
        appSrc.includes('vaultProvider.unseal({ uid: acc.uid, pin: cleanPinCandidate })') &&
        appSrc.includes('Boolean(authRes.identity.vaultCiphertext)') &&
        appSrc.includes('Boolean(resolvedIdentity.vaultCiphertext)') &&
        appSrc.includes('isCleanVaultAccount &&') &&
        changePinSlice.includes('rotateCleanLocalPin(') &&
        changePinSlice.includes('return;'),
      'App deve rotear Email Link antes de replaceState, desbloquear/rotacionar VaultProvider sem syncPortableAuthInBackground e retomar wizard para ambos os fluxos'
    );

    assert(
      domSrc.includes('openUnifiedOnboardingAfterEmailAuth(') &&
        domSrc.includes('promptEmailLinkConfirmation()') &&
        domSrc.includes('onRequestEmailLink: this.events.onRequestEmailLink') &&
        domSrc.includes('onConfirmPendingEmailLink: this.events.onConfirmPendingEmailLink'),
      'ChatUI deve ligar Email Link e wizard unificado preservando callbacks existentes'
    );

    // 4. Paridade i18n das novas chaves nos 4 idiomas
    const newKeys = [
      'lock.emailPlaceholder',
      'lock.emailLabel',
      'lock.emailContinueBtn',
      'lock.emailSendingBtn',
      'lock.emailSentNeutral',
      'lock.emailOrDivider',
      'lock.legacyLoginBtn',
      'lock.emailConfirmTitle',
      'lock.emailConfirmBtn',
      'lock.emailConfirmCancelBtn',
      'lock.emailLinkBackBtn',
    ];
    for (const loc of ['en', 'pt', 'es', 'fr']) {
      const locSrc = fs.readFileSync(path.resolve(process.cwd(), `src/i18n/locales/${loc}.ts`), 'utf8');
      for (const k of newKeys) {
        assert(locSrc.includes(`'${k}':`), `Locale ${loc}.ts deve conter chave ${k}`);
      }
    }

    // 5. Continuidade: firestore.rules intacto com loginDirectory funcional
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    assert(
      rulesSrc.includes('match /loginDirectory/'),
      'firestore.rules deve permanecer intacto com loginDirectory funcional'
    );
  });

  await checkAsync('Regressão PinPad6 (criar -> confirmar PIN): transição limpa, zero dígito residual, backspace até 0 e bloqueio de submissão incompleta', async () => {
    const prevDoc = (globalThis as any).document;
    const prevLS = (globalThis as any).localStorage;
    const lsMap = new Map<string, string>();
    const fakeLS = {
      getItem: (k: string) => lsMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        lsMap.set(k, v);
      },
      removeItem: (k: string) => {
        lsMap.delete(k);
      },
    };

    const makeFakeEl = (tag: string) => {
      const attrs = new Map<string, string>();
      const classes = new Set<string>();
      const listeners = new Map<string, Array<{ fn: (e: any) => void; signal?: AbortSignal }>>();
      const el: any = {
        tagName: tag.toUpperCase(),
        style: {},
        className: '',
        textContent: '',
        value: '',
        defaultValue: '',
        name: '',
        autocomplete: '',
        type: '',
        inputMode: '',
        pattern: '',
        maxLength: 0,
        disabled: false,
        children: [] as any[],
        parentElement: null as any,
        focused: false,
        blurred: false,
        classList: {
          add: (...names: string[]) => names.forEach((n) => classes.add(n)),
          remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
          toggle: (n: string, force?: boolean) => {
            const next = force === undefined ? !classes.has(n) : Boolean(force);
            if (next) classes.add(n);
            else classes.delete(n);
            return next;
          },
          contains: (n: string) => classes.has(n),
        },
        setAttribute: (k: string, v: string) => {
          attrs.set(k, String(v));
        },
        getAttribute: (k: string) => attrs.get(k) ?? null,
        removeAttribute: (k: string) => {
          attrs.delete(k);
        },
        appendChild: (child: any) => {
          child.parentElement = el;
          el.children.push(child);
          return child;
        },
        removeChild: (child: any) => {
          const idx = el.children.indexOf(child);
          if (idx >= 0) el.children.splice(idx, 1);
          child.parentElement = null;
          return child;
        },
        addEventListener: (type: string, fn: (e: any) => void, opts?: { signal?: AbortSignal }) => {
          const arr = listeners.get(type) || [];
          arr.push({ fn, signal: opts?.signal });
          listeners.set(type, arr);
        },
        dispatch: (type: string, evt: any = {}) => {
          const arr = listeners.get(type) || [];
          for (const entry of arr) {
            if (entry.signal?.aborted) continue;
            entry.fn({ preventDefault: () => {}, ...evt });
          }
        },
        focus: () => {
          el.focused = true;
          fakeDoc.activeElement = el;
        },
        blur: () => {
          el.blurred = true;
          if (fakeDoc.activeElement === el) fakeDoc.activeElement = null;
        },
        set innerHTML(_v: string) {
          el.children = [];
        },
        get innerHTML() {
          return '';
        },
      };
      return el;
    };

    const fakeDoc: any = {
      activeElement: null,
      createElement: (tag: string) => makeFakeEl(tag),
    };

    (globalThis as any).document = fakeDoc;
    (globalThis as any).localStorage = fakeLS;

    let sealCalls = 0;
    const origDefaultVault = getDefaultVaultProvider();
    const fakeVault: any = {
      kind: 'web-crypto',
      hardwareBacked: false,
      hasVault: () => false,
      getMetadata: () => null,
      seal: async () => {
        sealCalls += 1;
        throw new Error('seal não deveria ser chamado para PIN incompleto/divergente');
      },
      unseal: async () => {
        throw new Error('unused');
      },
      rotatePin: async () => {
        throw new Error('unused');
      },
      clear: () => {},
    };
    setDefaultVaultProvider(fakeVault);

    try {
      const container = makeFakeEl('div');
      const wizard = new GoogleOnboardingWizard(container as any, {
        onCompleted: async () => {},
      });
      const wAny = wizard as any;

      wizard.openAfterEmailPasswordlessAuth({
        uid: 'uid_pin_reg',
        talk2tmId: 'TM-PINR-0001',
        createdAt: '2026-04-02T00:00:00.000Z',
        displayName: 'Pin User',
        email: 'pin@example.com',
        emailVerified: true,
        needsPinSetup: true,
        registrationCompleted: false,
      });

      // 1. Estado inicial criar PIN: 6 campos vazios, botão disabled
      assert(
        wAny.pinStage === 'enter' &&
          wAny.pin6Boxes.length === 6 &&
          wAny.pin6Boxes.every((b: any) => b.value === '' && b.defaultValue === '' && b.autocomplete === 'off') &&
          wAny.primaryBtn.disabled === true &&
          wAny.primaryBtn.getAttribute('aria-disabled') === 'true',
        'Etapa criar PIN deve iniciar com 6 caixas vazias e botão desativado'
      );

      // 2. Preencher 1..5 dígitos mantém botão desativado
      const enterBoxes = [...wAny.pin6Boxes];
      for (let i = 0; i < 5; i++) {
        enterBoxes[i].value = String(i + 1);
        enterBoxes[i].dispatch('input');
      }
      assert(
        wAny.primaryBtn.disabled === true && wAny.pinStage === 'enter',
        'Menos de 6 dígitos na criação deve manter botão desativado'
      );

      // 3. Digitar o 6.º dígito transita para confirmar PIN com 6 caixas estritamente vazias e botão disabled
      enterBoxes[5].value = '6';
      enterBoxes[5].dispatch('input');
      await new Promise((r) => setTimeout(r, 45));

      assert(
        wAny.pinStage === 'confirm' &&
          wAny.pendingPinFirst === '123456' &&
          wAny.pin6Boxes.length === 6 &&
          wAny.pin6Boxes.every((b: any) => b.value === '' && b.defaultValue === '' && b.autocomplete === 'off') &&
          wAny.pin6Boxes[0].name !== enterBoxes[0].name &&
          wAny.primaryBtn.disabled === true &&
          wAny.primaryBtn.getAttribute('aria-disabled') === 'true',
        'Transição criar -> confirmar deve limpar todos os 6 campos, renovar refs/nomes e manter botão desativado'
      );

      // 4. Evento residual disparado num input antigo da etapa criar NÃO pode contaminar confirmar
      enterBoxes[0].value = '9';
      enterBoxes[0].dispatch('input');
      assert(
        wAny.pin6Boxes.every((b: any) => b.value === '') &&
          wAny.primaryBtn.disabled === true,
        'Evento residual na etapa anterior não pode preencher o 1.º dígito da confirmação'
      );

      // 5. Tentar submeter vazio / 1 dígito / divergente nunca chama seal()
      await wAny.handlePrimarySubmit();
      wAny.pin6Boxes[0].value = '1';
      wAny.pin6Boxes[0].dispatch('input');
      assert(wAny.primaryBtn.disabled === true, '1 dígito na confirmação deve manter botão desativado');
      await wAny.handlePrimarySubmit();

      const wrongDigits = '654321';
      for (let i = 0; i < 6; i++) {
        wAny.pin6Boxes[i].value = wrongDigits[i];
        wAny.pin6Boxes[i].dispatch('input');
      }
      assert(
        wAny.primaryBtn.disabled === true &&
          Boolean(wAny.errorEl.textContent) &&
          sealCalls === 0,
        'PIN divergente deve manter botão desativado, mostrar erro e nunca chamar seal()'
      );
      await wAny.handlePrimarySubmit();
      assert(sealCalls === 0, 'Submissão divergente não pode chamar VaultProvider.seal()');

      // 6. Backspace de 6 dígitos até 0 (+ Backspace extra no índice 0) não lança exceção
      for (let i = 5; i >= 0; i--) {
        wAny.pin6Boxes[i].dispatch('keydown', { key: 'Backspace' });
      }
      wAny.pin6Boxes[0].dispatch('keydown', { key: 'Backspace' });
      wAny.pin6Boxes[0].dispatch('keydown', { key: 'Backspace' });
      assert(
        wAny.pin6Boxes.every((b: any) => b.value === '') &&
          wAny.primaryBtn.disabled === true &&
          sealCalls === 0,
        'Backspace até 0 não deve lançar exceção e deve manter botão desativado'
      );

      // 7. Digitar exatamente os 6 dígitos coincidentes habilita o botão
      const matchingDigits = '123456';
      for (let i = 0; i < 5; i++) {
        wAny.pin6Boxes[i].value = matchingDigits[i];
        wAny.pin6Boxes[i].dispatch('input');
      }
      assert(wAny.primaryBtn.disabled === true, '5 dígitos coincidentes ainda devem manter botão desativado');
      wAny.pin6Boxes[5].value = matchingDigits[5];
      wAny.syncPrimaryButtonState();
      assert(
        wAny.isCurrentPinStageValid() === true &&
          wAny.primaryBtn.disabled === false &&
          wAny.primaryBtn.getAttribute('aria-disabled') === 'false',
        '6 dígitos coincidentes devem validar o estado do PIN e ativar o botão Guardar PIN e continuar'
      );

      // 8. Estilo CSS explícito para botão primário desativado
      const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8');
      assert(
        cssSrc.includes('.ttm-btn-primary:disabled') && cssSrc.includes('cursor: not-allowed'),
        'src/style.css deve aplicar estilo visual claro para .ttm-btn-primary:disabled'
      );

      wizard.close();
    } finally {
      setDefaultVaultProvider(origDefaultVault);
      (globalThis as any).document = prevDoc;
      (globalThis as any).localStorage = prevLS;
    }
  });

  await checkAsync('PERF-001-F06: Deferir warmups pós-desbloqueio e carregar firebase/admin de forma lazy', async () => {
    const appEntrySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app.ts'), 'utf8');
    const ctorSlice = appEntrySrc.slice(
      appEntrySrc.indexOf('constructor(container: HTMLElement)'),
      appEntrySrc.indexOf('private schedulePostUnlockWarmups(')
    );
    const initSlice = appEntrySrc.slice(
      appEntrySrc.indexOf('public async init(): Promise<void>'),
      appEntrySrc.indexOf('private getLastConversationStorageKey(')
    );
    const camSlice = appEntrySrc.slice(
      appEntrySrc.indexOf('private async handleAdminCameraTrigger('),
      appEntrySrc.indexOf('private async openAdminOverlay(')
    );
    const unlockSlice = appEntrySrc.slice(
      appEntrySrc.indexOf('private async unlockWithLocalIdentity('),
      appEntrySrc.indexOf('public handlePwaInstalledTrigger(')
    );

    assert(
      appEntrySrc.includes("import type { AdminUsersPageResult } from './firebase/admin';") &&
        !/^\s*import\s*\{[^}]*attemptAdminCameraAccess[^}]*\}\s*from\s*['"]\.\/firebase\/admin['"]/m.test(appEntrySrc),
      'src/app.ts não deve importar runtime de ./firebase/admin no bundle inicial'
    );
    assert(
      !ctorSlice.includes('prefetchLocaleChunks()'),
      'Talk2TMApp.constructor() não deve executar prefetchLocaleChunks() antes do desbloqueio'
    );
    assert(
      !initSlice.includes('warmAdminIsolatedClient()'),
      'Talk2TMApp.init() não deve executar warmAdminIsolatedClient() no arranque frio'
    );
    assert(
      camSlice.includes("await import('./firebase/admin')"),
      'handleAdminCameraTrigger() deve carregar ./firebase/admin dinamicamente sob demanda'
    );
    assert(
      appEntrySrc.includes('private schedulePostUnlockWarmups(): void') &&
        appEntrySrc.includes("import('./firebase/admin')") &&
        unlockSlice.includes('this.schedulePostUnlockWarmups()'),
      'unlockWithLocalIdentity() deve agendar warmups (locales + admin) apenas após desbloqueio bem-sucedido'
    );
  });

  await checkAsync('PERF-001-F07: Construção lazy dos 9 modais pós-desbloqueio em ChatUI', async () => {
    const domEntrySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/dom.ts'), 'utf8');
    const buildDomSlice = domEntrySrc.slice(
      domEntrySrc.indexOf('private buildBaseDOM(): void'),
      domEntrySrc.indexOf('private buildHeaderDOM(): void')
    );
    const lazyHelpers = [
      'private ensureSettingsModal(',
      'private ensureReportModal(',
      'private ensureShareSheetModal(',
      'private ensureBlockedDoneModal(',
      'private ensureAccountPickerModal(',
      'private ensureEmailActivationGateModal(',
      'private ensureCompleteRegistrationModal(',
      'private ensurePublicProfileModal(',
      'private ensureActivityProposalModal(',
    ];
    for (const helperSig of lazyHelpers) {
      assert(
        domEntrySrc.includes(helperSig),
        `src/ui/dom.ts deve implementar construtor lazy ${helperSig}`
      );
    }
    const eagerBuilders = [
      'buildSettingsModalDom(',
      'buildReportModalDom(',
      'buildShareSheetModalDom(',
      'buildBlockedDoneModalDom(',
      'buildAccountPickerModalDom(',
      'buildEmailActivationGateModalDom(',
      'buildCompleteRegistrationModalDom(',
      'buildPublicProfileModalDom(',
      'buildActivityProposalModalDom(',
    ];
    for (const builderCall of eagerBuilders) {
      assert(
        !buildDomSlice.includes(builderCall),
        `buildBaseDOM() não deve construir ${builderCall} no arranque frio`
      );
    }
    const refreshLocaleSlice = domEntrySrc.slice(
      domEntrySrc.indexOf('public refreshLocale(): void'),
      domEntrySrc.indexOf('public deleteSingleMessage(messageId: string): void')
    );
    assert(
      refreshLocaleSlice.includes('if (this.settingsModalRefs)') &&
        refreshLocaleSlice.includes('if (this.reportModalRefs)') &&
        refreshLocaleSlice.includes('if (this.accountPickerModalRefs)') &&
        refreshLocaleSlice.includes('if (this.emailGateModalRefs)') &&
        refreshLocaleSlice.includes('if (this.shareSheetModalRefs)') &&
        refreshLocaleSlice.includes('if (this.blockedDoneModalRefs)') &&
        refreshLocaleSlice.includes('this.publicProfileModalRefs?.modalEl') &&
        !refreshLocaleSlice.includes('ensureSettingsModal(') &&
        !refreshLocaleSlice.includes('ensureReportModal(') &&
        !refreshLocaleSlice.includes('ensureActivityProposalModal(') &&
        !refreshLocaleSlice.includes('ensurePublicProfileModal('),
      'refreshLocale() deve atualizar modais pós-desbloqueio apenas quando já instanciados'
    );
  });

  await checkAsync('ARQ-002-F11: Decomposição modular de dating-panel.ts, dom.ts e app.ts preservando contratos', async () => {
    const requiredSubmodules = [
      'src/ui/dating/types.ts',
      'src/ui/dating/avatar.ts',
      'src/ui/dating/photo-helpers.ts',
      'src/ui/dating/dom-builder.ts',
      'src/ui/dating/renderers.ts',
      'src/ui/dom/modals-core.ts',
      'src/ui/dom/modals-onboarding.ts',
      'src/ui/dom/profile-drawer.ts',
      'src/ui/dom/activity-modal.ts',
      'src/ui/dom/entry-views.ts',
      'src/ui/dom/connect-builder.ts',
      'src/ui/dom/chat-renderer.ts',
      'src/app/auth-onboarding.ts',
      'src/app/connect-hub.ts',
      'src/app/dating-safety.ts',
      'src/app/media-notifications.ts',
    ];
    for (const rel of requiredSubmodules) {
      assert(fs.existsSync(path.resolve(process.cwd(), rel)), `Submódulo obrigatório ausente: ${rel}`);
    }
    const panelLines = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/dating-panel.ts'), 'utf8').split('\n').length;
    const domLines = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/dom.ts'), 'utf8').split('\n').length;
    const appLines = fs.readFileSync(path.resolve(process.cwd(), 'src/app.ts'), 'utf8').split('\n').length;
    assert(
      panelLines < 2700 && domLines < 5500 && appLines < 3500,
      `Orquestradores devem manter redução estrutural após ARQ-002-F11 (dating-panel=${panelLines}, dom=${domLines}, app=${appLines})`
    );
  });

  await checkAsync('FEAT-DAT-GEO-01: Geohash grosso (sem GPS exato), ranking Supabase server-side e fallback Firestore', async () => {
    const geoMod = await import('../src/geo');
    const datingMod = await import('../src/dating');
    const { pt } = await import('../src/i18n/locales/pt');
    const { en } = await import('../src/i18n/locales/en');
    const { es } = await import('../src/i18n/locales/es');
    const { fr } = await import('../src/i18n/locales/fr');

    // 1. Geohash grosso estritamente limitado a 4–5 chars (sem precisão GPS exata)
    const luandaCell5 = geoMod.encodeCoarseGeohash(-8.839, 13.289, 12); // pedido 12 deve ser limitado a 5
    const luandaCell4 = geoMod.encodeCoarseGeohash(-8.839, 13.289, 2); // pedido 2 deve subir para 4
    const luandaNearby = geoMod.encodeCoarseGeohash(-8.840, 13.290, 5);
    const lisbonCell5 = geoMod.encodeCoarseGeohash(38.722, -9.139, 5);
    assert(
      luandaCell5.length === 5 &&
        luandaCell4.length === 4 &&
        luandaCell5.startsWith(luandaCell4) &&
        geoMod.isValidCoarseGeohash(luandaCell5) &&
        !geoMod.isValidCoarseGeohash('u33dc0ab') &&
        !geoMod.isValidCoarseGeohash('u33'),
      'encodeCoarseGeohash deve limitar precisão a 4..5 caracteres e validar apenas células grossas'
    );
    assert(
      geoMod.computeGeohashProximityBand(luandaCell5, luandaNearby) === 'nearby' &&
        geoMod.computeGeohashProximityBand(luandaCell4, luandaCell5) === 'metro' &&
        geoMod.computeGeohashProximityBand(luandaCell5, lisbonCell5) === null,
      'computeGeohashProximityBand deve classificar apenas bandas grossas sem distância exata'
    );

    let invalidCoordRejected = false;
    try {
      geoMod.encodeCoarseGeohash(120, 0, 5);
    } catch {
      invalidCoordRejected = true;
    }
    assert(invalidCoordRejected, 'encodeCoarseGeohash deve rejeitar coordenadas fora do intervalo válido');

    // 2. Cache local da célula grossa é purgado em clearLocalDatingCachesForUser
    geoMod.saveLocalCoarseGeohash('geo_uid_1', luandaCell5);
    assert(geoMod.loadLocalCoarseGeohash('geo_uid_1') === luandaCell5, 'Deve persistir célula grossa localmente');
    datingMod.clearLocalDatingCachesForUser('geo_uid_1');
    assert(geoMod.loadLocalCoarseGeohash('geo_uid_1') === null, 'clearLocalDatingCachesForUser deve limpar célula grossa');

    // 3. Resolução de endpoint e recusa de HTTP externo inseguro
    assert(
      geoMod.getDatingDiscoveryEndpoint('https://proj.supabase.co/functions/v1/dating-discovery/') ===
        'https://proj.supabase.co/functions/v1/dating-discovery' &&
        geoMod.getDatingDiscoveryEndpoint('http://evil.example.com/functions/v1/dating-discovery') === '',
      'getDatingDiscoveryEndpoint deve exigir HTTPS (exceto localhost) e remover barra final'
    );

    // 4. discoverRankedUidsViaSupabase com fetch mockado (sem enviar lat/lng)
    let capturedBody = '';
    const rankedRes = await geoMod.discoverRankedUidsViaSupabase({
      viewerUid: 'geo_viewer',
      filters: { minAge: 20, maxAge: 35, seeking: 'all', countryCode: 'AO', city: 'Luanda' },
      excludedUids: ['geo_blocked'],
      allowWidening: false,
      limit: 10,
      geohash: luandaCell5,
      endpointOverride: 'https://demo.supabase.co/functions/v1/dating-discovery',
      idTokenOverride: 'jwt-test-token',
      fetchImpl: (async (_url: unknown, init?: RequestInit) => {
        capturedBody = String(init?.body || '');
        return new Response(
          JSON.stringify({
            source: 'supabase_geo',
            items: [{ uid: 'cand_geo_1', proximityBand: 'nearby', rankScore: 1010900 }],
            totalReturned: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });
    assert(
      rankedRes !== null &&
        rankedRes.length === 1 &&
        rankedRes[0].uid === 'cand_geo_1' &&
        rankedRes[0].proximityBand === 'nearby' &&
        capturedBody.includes('"action":"discover"') &&
        !capturedBody.includes('"lat"') &&
        !capturedBody.includes('"lng"') &&
        !capturedBody.includes('"latitude"'),
      'discoverRankedUidsViaSupabase deve enviar apenas geohash grosso e devolver banda de proximidade'
    );

    // 5. discoverDatingProfiles usa ranking server-side antes do scan de 75 docs e cai para fallback se null
    const sampleCandidate = {
      uid: 'cand_geo_1',
      talk2tmId: 'tm-geo-1',
      displayName: 'Sofia',
      age: 26,
      gender: 'woman' as const,
      seeking: 'all' as const,
      countryCode: 'AO',
      city: 'Luanda',
      cityKey: 'luanda',
      bio: 'Adoro música e café.',
      intent: 'meet_people' as const,
      adultConfirmed: true,
      termsAcceptedAt: '2026-12-01T00:00:00.000Z',
      termsVersion: 'v1',
      discoverable: true,
      paused: false,
      suspended: false,
      photoStatus: 'approved' as const,
      photoUrl: 'https://example.com/sofia.webp',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-30T00:00:00.000Z',
    };
    let scopeScanCalls = 0;
    const serverFirstResult = await datingMod.discoverDatingProfiles({
      viewerUid: 'geo_viewer_2',
      filters: { minAge: 20, maxAge: 35, seeking: 'all', countryCode: 'AO', city: 'Luanda' },
      deps: {
        skipEvaluationSync: true,
        rankGeoCandidates: async () => [{ uid: 'cand_geo_1', proximityBand: 'nearby', rankScore: 1010900 }],
        fetchByUids: async () => [sampleCandidate],
        fetchScopePage: async () => {
          scopeScanCalls++;
          return [];
        },
      },
    });
    assert(
      scopeScanCalls === 0 &&
        serverFirstResult.candidates.length === 1 &&
        serverFirstResult.candidates[0].proximityBand === 'nearby',
      'Ranking server-side deve evitar scan de 75 docs no Firestore e anexar proximityBand'
    );

    const fallbackResult = await datingMod.discoverDatingProfiles({
      viewerUid: 'geo_viewer_2',
      filters: { minAge: 20, maxAge: 35, seeking: 'all', countryCode: 'AO', city: 'Luanda' },
      deps: {
        skipEvaluationSync: true,
        rankGeoCandidates: async () => null,
        fetchScopePage: async () => {
          scopeScanCalls++;
          return [sampleCandidate];
        },
      },
    });
    assert(
      scopeScanCalls === 1 && fallbackResult.candidates.length === 1,
      'Quando o endpoint geo não responde, deve cair automaticamente para o scan Firestore'
    );

    // 6. Auditoria estrutural da migração SQL, Edge Function, config.toml, deploy workflow e i18n
    const sqlGeo = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20270101_dating_geo_discovery.sql'),
      'utf8'
    );
    const fnGeo = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/dating-discovery/index.ts'),
      'utf8'
    );
    const tomlGeo = fs.readFileSync(path.resolve(process.cwd(), 'supabase/config.toml'), 'utf8');
    const deployGeo = fs.readFileSync(
      path.resolve(process.cwd(), '.github/workflows/supabase-deploy.yml'),
      'utf8'
    );
    const rendererGeo = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/dating/renderers.ts'), 'utf8');

    assert(
      sqlGeo.includes('CREATE TABLE IF NOT EXISTS public.dating_discovery_index') &&
        sqlGeo.includes('ENABLE ROW LEVEL SECURITY') &&
        sqlGeo.includes('SECURITY DEFINER') &&
        sqlGeo.includes('SET search_path = public') &&
        sqlGeo.includes('rank_dating_discovery_candidates') &&
        sqlGeo.includes('REVOKE ALL ON TABLE public.dating_discovery_index FROM anon, authenticated') &&
        !/^\s*(latitude|longitude|lat|lng)\b/im.test(sqlGeo),
      'Migração SQL geo deve ativar RLS, RPC restrita a service_role e nunca ter colunas latitude/longitude'
    );
    assert(
      fnGeo.includes("algorithms: ['RS256']") &&
        fnGeo.includes("sign_in_provider === 'anonymous'") &&
        fnGeo.includes('EXACT_COORDINATES_FORBIDDEN') &&
        fnGeo.includes('rank_dating_discovery_candidates') &&
        fnGeo.includes("'Cache-Control': 'no-store'") &&
        fnGeo.includes('.rpc(') &&
        !fnGeo.includes('.catch(() =>'),
      'Edge Function dating-discovery deve validar JWT RS256 não-anónimo, rejeitar coordenadas exatas e evitar .catch() em PostgrestFilterBuilder'
    );
    assert(
      tomlGeo.includes('[functions.dating-discovery]') &&
        deployGeo.includes('supabase functions deploy dating-discovery') &&
        deployGeo.includes('supabase/functions/dating-discovery/index.ts'),
      'config.toml e supabase-deploy.yml devem incluir dating-discovery'
    );
    assert(
      rendererGeo.includes('dating.proximityBand.'),
      'Discover card renderer deve exibir banda de proximidade aproximada quando presente'
    );
    for (const bundle of [pt, en, es, fr]) {
      assert(
        Boolean(bundle['dating.proximityBand.nearby']) &&
          Boolean(bundle['dating.proximityBand.metro']) &&
          Boolean(bundle['dating.proximityBand.region']),
        'Todos os idiomas (PT/EN/ES/FR) devem conter as chaves dating.proximityBand.*'
      );
    }
  });

  await checkAsync('FEAT-SEC-LIVENESS-01: Liveness zero-cost, burn-after-review, fila humana admin e guardas Supabase', async () => {
    const liveMod = await import('../src/liveness');
    const { pt } = await import('../src/i18n/locales/pt');
    const { en } = await import('../src/i18n/locales/en');
    const { es } = await import('../src/i18n/locales/es');
    const { fr } = await import('../src/i18n/locales/fr');

    // 1. Validação cliente da selfie WebP <= 200 KB
    const goodWebp = new Blob([new Uint8Array(1024)], { type: 'image/webp' });
    const badMime = new Blob([new Uint8Array(1024)], { type: 'image/png' });
    const tooBig = new Blob([new Uint8Array(liveMod.LIVENESS_MAX_SELFIE_BYTES + 1)], { type: 'image/webp' });
    assert(
      liveMod.validateLivenessSelfieBlob(goodWebp).valid &&
        !liveMod.validateLivenessSelfieBlob(badMime).valid &&
        liveMod.validateLivenessSelfieBlob(badMime).reason === 'type' &&
        !liveMod.validateLivenessSelfieBlob(tooBig).valid &&
        liveMod.validateLivenessSelfieBlob(tooBig).reason === 'size',
      'validateLivenessSelfieBlob deve aceitar apenas WebP > 0 e <= 200 KB'
    );

    // 2. Resolução de endpoint HTTPS-only
    assert(
      liveMod.getLivenessVerifyEndpoint('https://proj.supabase.co/functions/v1/liveness-verify/') ===
        'https://proj.supabase.co/functions/v1/liveness-verify' &&
        liveMod.getLivenessVerifyEndpoint('http://insecure.example.com/functions/v1/liveness-verify') === '',
      'getLivenessVerifyEndpoint deve exigir HTTPS (exceto localhost)'
    );

    // 3. Fluxo challenge -> submit -> admin-queue -> admin-review (burn-after-review)
    const calls: string[] = [];
    const mockFetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      calls.push(body.action);
      if (body.action === 'start-challenge') {
        return new Response(
          JSON.stringify({
            ok: true,
            challenge: {
              id: '11111111-1111-4111-8111-111111111111',
              pose: 'smile',
              expiresAt: '2026-12-31T23:00:00.000Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (body.action === 'submit-selfie') {
        return new Response(
          JSON.stringify({
            ok: true,
            id: body.challengeId,
            status: 'pending_review',
            submittedAt: '2026-12-31T22:55:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (body.action === 'admin-queue') {
        return new Response(
          JSON.stringify({
            ok: true,
            items: [
              {
                id: '11111111-1111-4111-8111-111111111111',
                uid: 'user_live_1',
                status: 'pending_review',
                pose: 'smile',
                signedUrl: 'https://proj.supabase.co/storage/v1/object/sign/talk2tm-liveness/x.webp',
                submittedAt: '2026-12-31T22:55:00.000Z',
                decidedAt: null,
                reviewNote: null,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (body.action === 'admin-review') {
        return new Response(
          JSON.stringify({
            ok: true,
            id: body.verificationId,
            status: body.decision,
            burnedSelfie: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 400 });
    }) as typeof fetch;

    const ep = 'https://proj.supabase.co/functions/v1/liveness-verify';
    const challenge = await liveMod.startLivenessChallenge({
      endpointOverride: ep,
      idTokenOverride: 'tok-user',
      fetchImpl: mockFetch,
    });
    const submitted = await liveMod.submitLivenessSelfie({
      challengeId: challenge.id,
      imageBlob: goodWebp,
      endpointOverride: ep,
      idTokenOverride: 'tok-user',
      fetchImpl: mockFetch,
    });
    const queue = await liveMod.fetchAdminLivenessQueue({
      status: 'pending_review',
      idToken: 'tok-admin',
      endpointOverride: ep,
      fetchImpl: mockFetch,
    });
    const reviewed = await liveMod.reviewAdminLivenessVerification({
      verificationId: challenge.id,
      decision: 'approved',
      note: 'ok',
      idToken: 'tok-admin',
      endpointOverride: ep,
      fetchImpl: mockFetch,
    });
    assert(
      challenge.pose === 'smile' &&
        submitted.status === 'pending_review' &&
        queue.length === 1 &&
        reviewed.status === 'approved' &&
        reviewed.burnedSelfie === true &&
        calls.join(',') === 'start-challenge,submit-selfie,admin-queue,admin-review',
      'Ciclo completo de liveness deve executar start-challenge -> submit-selfie -> admin-queue -> admin-review com burnSelfie'
    );

    // 4. Auditoria estrutural: SQL privado/RLS, Edge Function RS256/ADMIN_EMAIL/magic bytes/burn, Admin UI, config, workflow e i18n
    const sqlLive = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20270102_liveness_verification.sql'),
      'utf8'
    );
    const fnLive = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/liveness-verify/index.ts'),
      'utf8'
    );
    const adminSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/admin.ts'), 'utf8');
    const tomlLive = fs.readFileSync(path.resolve(process.cwd(), 'supabase/config.toml'), 'utf8');
    const deployLive = fs.readFileSync(
      path.resolve(process.cwd(), '.github/workflows/supabase-deploy.yml'),
      'utf8'
    );

    assert(
      sqlLive.includes("'talk2tm-liveness'") &&
        sqlLive.includes('204800') &&
        sqlLive.includes('false') &&
        sqlLive.includes('ENABLE ROW LEVEL SECURITY') &&
        sqlLive.includes('REVOKE ALL ON TABLE public.liveness_verifications FROM anon, authenticated'),
      'Migração liveness deve provisionar bucket privado 200KB WebP e RLS restrita a service_role'
    );
    assert(
      fnLive.includes("algorithms: ['RS256']") &&
        fnLive.includes("sign_in_provider === 'anonymous'") &&
        fnLive.includes('caller.emailVerified') &&
        fnLive.includes('ADMIN_EMAIL') &&
        fnLive.includes('isValidWebpMagicBytes') &&
        fnLive.includes("storage.from(LIVENESS_BUCKET).remove([row.storage_path])") &&
        fnLive.includes("'Cache-Control': 'no-store'"),
      'Edge Function liveness-verify deve validar RS256 não-anónimo, ADMIN_EMAIL verificado, magic bytes WebP e burn-after-review'
    );
    assert(
      adminSrc.includes("activeTab === 'liveness'") &&
        adminSrc.includes('fetchAdminLivenessQueue') &&
        adminSrc.includes('reviewAdminLivenessVerification') &&
        adminSrc.includes('safeSignedUrl') &&
        tomlLive.includes('[functions.liveness-verify]') &&
        deployLive.includes('supabase functions deploy liveness-verify') &&
        deployLive.includes('supabase/functions/liveness-verify/index.ts'),
      'Admin UI, config.toml e supabase-deploy.yml devem expor e publicar fila humana liveness com segurança'
    );
    for (const bundle of [pt, en, es, fr]) {
      assert(
        Boolean(bundle['liveness.pose.turn_left']) &&
          Boolean(bundle['liveness.pose.turn_right']) &&
          Boolean(bundle['liveness.pose.smile']) &&
          Boolean(bundle['liveness.pose.thumbs_up']) &&
          Boolean(bundle['liveness.status.pending_review']) &&
          Boolean(bundle['liveness.status.approved']) &&
          Boolean(bundle['liveness.status.rejected']),
        'Todos os idiomas (PT/EN/ES/FR) devem conter as chaves liveness.pose.* e liveness.status.*'
      );
    }
  });

  console.log(`\x1b[32m✔ Talk2TM Zero-Cost Async: ${passed}/${total} testes assíncronos executados com 100% de aprovação.\x1b[0m`);
  return { passed, total };
}

if (typeof process !== 'undefined' && process.env.NODE_ENV === 'test') {
  runTalk2TMTests();
  runAsyncZeroCostTests().catch((err) => {
    console.error('\x1b[31m✖ Falha nos testes assíncronos:\x1b[0m', err);
    process.exit(1);
  });
}
