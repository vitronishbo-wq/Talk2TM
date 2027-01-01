import { signOut } from 'firebase/auth';
import { t } from '../i18n';
import {
  checkCurrentEmailActivation,
  completeEmailPasswordlessSignIn,
  completePasswordResetInApp,
  deleteOwnAccountCompletely,
  findLocalIdentitiesByPin,
  formatPinLockoutError,
  getActiveVaultPinLengths,
  getAllLocalIdentities,
  getDefaultVaultProvider,
  getLocalIdentity,
  getPinAttemptStatus,
  getLocalOnboardingProgress,
  LocalIdentity,
  loginWithIdentifierAndPin,
  recordFailedPinAttempt,
  registerAccountWithEmail,
  requestEmailPasswordlessLink,
  resendEmailActivationLink,
  resetPinAttemptGuard,
  rotateCleanLocalPin,
  signInWithGooglePopupAccount,
  syncPortableAuthInBackground,
  updateLocalPinForAccount,
  upsertLocalIdentity,
  authenticateVaultIdentity,
} from '../identity';
import { getCurrentAuthUser, getFirebaseAuth } from '../firebase/firestore';
import {
  attributeRegistrationReferral,
  clearPendingReferralCode,
  getPendingReferralCode,
} from '../referral';
import {
  clearMonitorContext,
  getMonitorContext,
  saveSession,
} from '../storage/indexeddb';
import { UserSession } from '../types';
import { clearReloadDraft } from '../utils/build-info';
import type { ChatUI } from '../ui/dom';

export interface AuthOnboardingContext {
  ui: ChatUI;
  getCurrentSession: () => UserSession | null;
  hasAdminOverlay: () => boolean;
  getIsCheckingCustomPin: () => boolean;
  setIsCheckingCustomPin: (val: boolean) => void;
  getIsEphemeralSession: () => boolean;
  getActiveUnlockPin: () => string | null;
  setActiveUnlockPin: (pin: string | null) => void;
  getPendingActivationIdentity: () => LocalIdentity | null;
  setPendingActivationIdentity: (id: LocalIdentity | null) => void;
  getPendingActivationPin: () => string | null;
  setPendingActivationPin: (pin: string | null) => void;
  getPendingEmailLinkHref: () => string | null;
  setPendingEmailLinkHref: (href: string | null) => void;
  getHubConversationIds: () => string[];
  unlockWithLocalIdentity: (
    identity: LocalIdentity,
    pin?: string,
    options?: { ephemeral?: boolean; skipPinCheckIfAuthed?: boolean; vaultVerified?: boolean }
  ) => Promise<boolean>;
  closeCurrentSessionBeforeAccountChange: () => Promise<void>;
  resetSessionStateForSwitch: (options?: { preservePendingActivation?: boolean }) => void;
  abortActiveDatingPhotoUpload: () => void;
  startMediaCoordinatorIfEligible: (session: UserSession | null) => void;
  surfacePendingAlertsAfterGate: () => void;
  syncUnifiedAppBadge: () => void;
}

export async function tryUnlockCustomPinFromCalculatorFlow(
  ctx: AuthOnboardingContext,
  displayValue: string,
  inputSequence: string,
  selectedUid?: string | null
): Promise<boolean> {
  if (ctx.hasAdminOverlay() || ctx.getCurrentSession() || ctx.getIsCheckingCustomPin()) return false;
  const guardStatus = getPinAttemptStatus();
  if (!guardStatus.allowed) return false;

  const selectedAcc = selectedUid
    ? getAllLocalIdentities().find((a) => a.uid === selectedUid) || null
    : null;

  // Contas limpas (Opção A / VaultProvider): desbloqueio exclusivamente local sem pinFastHash nem loginDirectory
  const vaultProvider = getDefaultVaultProvider();
  const cleanPinCandidate = (displayValue || inputSequence || '').trim();
  if (/^\d{6}$/.test(cleanPinCandidate)) {
    const candidatePool = selectedUid
      ? getAllLocalIdentities().filter((a) => a.uid === selectedUid)
      : getAllLocalIdentities();
    const vaultBacked = candidatePool.filter(
      (a) => !a.vaultCiphertext && vaultProvider.hasVault(a.uid)
    );
    if (vaultBacked.length > 0) {
      ctx.setIsCheckingCustomPin(true);
      try {
        const matchedVaultAccounts: LocalIdentity[] = [];
        for (const acc of vaultBacked) {
          try {
            await vaultProvider.unseal({ uid: acc.uid, pin: cleanPinCandidate });
            matchedVaultAccounts.push(acc);
          } catch {
            // PIN não corresponde a este cofre local; tenta próximo candidato.
          }
        }
        if (matchedVaultAccounts.length === 1) {
          resetPinAttemptGuard();
          await ctx.unlockWithLocalIdentity(matchedVaultAccounts[0], cleanPinCandidate, {
            vaultVerified: true,
          });
          return true;
        }
        if (matchedVaultAccounts.length >= 2) {
          resetPinAttemptGuard();
          ctx.ui.clearLockAndCalculatorInputs();
          ctx.ui.openAccountPickerModal(
            matchedVaultAccounts,
            async (selected) => {
              await ctx.unlockWithLocalIdentity(selected, cleanPinCandidate, {
                vaultVerified: true,
              });
            },
            () => ctx.ui.clearLockAndCalculatorInputs()
          );
          return true;
        }
        if (selectedUid && vaultBacked.some((a) => a.uid === selectedUid)) {
          return false;
        }
      } finally {
        ctx.setIsCheckingCustomPin(false);
      }
    }
  }

  const lengths =
    selectedAcc && typeof selectedAcc.pinLength === 'number' && selectedAcc.pinLength >= 6
      ? [selectedAcc.pinLength]
      : getActiveVaultPinLengths();
  if (lengths.length === 0) return false;

  ctx.setIsCheckingCustomPin(true);
  try {
    const candidates: string[] = [];
    const cleanDisplay = (displayValue || '').trim();
    const cleanSeq = (inputSequence || '').trim();

    if (/^\d{6,}$/.test(cleanDisplay) && lengths.includes(cleanDisplay.length)) {
      candidates.push(cleanDisplay);
    }
    for (const len of lengths) {
      if (cleanDisplay.length > len) {
        const suffix = cleanDisplay.slice(-len);
        if (/^\d+$/.test(suffix) && !candidates.includes(suffix)) {
          candidates.push(suffix);
        }
      }
      if (cleanSeq.length >= len) {
        const suffix = cleanSeq.slice(-len);
        if (/^\d+$/.test(suffix) && !candidates.includes(suffix)) {
          candidates.push(suffix);
        }
      }
    }

    for (const pin of candidates) {
      const matches = await findLocalIdentitiesByPin(pin);
      const scopedMatches = selectedUid
        ? matches.filter((m) => m.uid === selectedUid)
        : matches;
      if (scopedMatches.length === 1) {
        resetPinAttemptGuard();
        await ctx.unlockWithLocalIdentity(scopedMatches[0], pin);
        return true;
      }
      if (scopedMatches.length >= 2) {
        resetPinAttemptGuard();
        ctx.ui.clearLockAndCalculatorInputs();
        ctx.ui.openAccountPickerModal(
          scopedMatches,
          async (selected) => {
            await ctx.unlockWithLocalIdentity(selected, pin);
          },
          () => ctx.ui.clearLockAndCalculatorInputs()
        );
        return true;
      }
    }
    return false;
  } finally {
    ctx.setIsCheckingCustomPin(false);
  }
}

export async function unlockChatWithPasswordFlow(
  ctx: AuthOnboardingContext,
  password: string
): Promise<boolean> {
  if (ctx.hasAdminOverlay()) return false;

  const guardStatus = getPinAttemptStatus();
  if (!guardStatus.allowed) {
    const lockedMsg = formatPinLockoutError(guardStatus.remainingMs);
    ctx.ui.showPassError(lockedMsg);
    ctx.ui.showTemporaryNotice(lockedMsg);
    return false;
  }

  const cleanInput = (password || '').trim();
  const vaultMatches = await findLocalIdentitiesByPin(cleanInput);
  if (vaultMatches.length === 1) {
    resetPinAttemptGuard();
    return await ctx.unlockWithLocalIdentity(vaultMatches[0], cleanInput);
  }
  if (vaultMatches.length >= 2) {
    resetPinAttemptGuard();
    ctx.ui.clearLockAndCalculatorInputs();
    ctx.ui.openAccountPickerModal(
      vaultMatches,
      async (selected) => {
        await ctx.unlockWithLocalIdentity(selected, cleanInput);
      },
      () => ctx.ui.clearLockAndCalculatorInputs()
    );
    return true;
  }

  const savedIdentity = getLocalIdentity();
  if (
    savedIdentity &&
    !savedIdentity.pinFastHash &&
    cleanInput.toUpperCase() === savedIdentity.talk2tmId.toUpperCase()
  ) {
    resetPinAttemptGuard();
    return await ctx.unlockWithLocalIdentity(savedIdentity);
  }

  const failStatus = recordFailedPinAttempt();
  const isTmInput = /^TM-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(cleanInput);
  const hasSavedVault = getAllLocalIdentities().length > 0;
  let errMsg: string;
  if (!failStatus.allowed) {
    errMsg = formatPinLockoutError(failStatus.remainingMs);
  } else if (isTmInput) {
    errMsg = t('pass.errNeedNumericPin');
  } else if (!hasSavedVault) {
    errMsg = t('pass.errNoSavedVault');
  } else {
    errMsg = t('pass.errWrongPin');
  }
  ctx.ui.showPassError(errMsg);
  ctx.ui.showTemporaryNotice(errMsg);
  return false;
}

export async function handleRequestEmailPasswordlessLinkFlow(
  email: string
): Promise<{ email: string }> {
  const res = await requestEmailPasswordlessLink({ email });
  return { email: res.email };
}

export async function handleCompleteEmailPasswordlessLinkFlow(
  ctx: AuthOnboardingContext,
  href: string,
  explicitEmail?: string
): Promise<void> {
  ctx.ui.closeGoogleOnboardingWizard();
  if (ctx.getCurrentSession() || getCurrentAuthUser()) {
    await ctx.closeCurrentSessionBeforeAccountChange();
  }
  ctx.setPendingEmailLinkHref(href);
  try {
    const res = await completeEmailPasswordlessSignIn({
      href,
      email: explicitEmail,
    });
    ctx.setPendingEmailLinkHref(null);
    const existingLocal = getAllLocalIdentities().find((a) => a.uid === res.uid) || null;
    const hasVault = getDefaultVaultProvider().hasVault(res.uid);
    const resolvedUsername = res.username || existingLocal?.username;
    const resolvedPhoneHash = res.phoneHash || existingLocal?.phoneHash;
    const resolvedPhoneMasked = res.phoneMasked || existingLocal?.phoneMasked;
    const localMeta: LocalIdentity = {
      uid: res.uid,
      talk2tmId: res.talk2tmId,
      ...(resolvedUsername ? { username: resolvedUsername } : {}),
      displayName: existingLocal?.displayName || res.displayName,
      internalEmail: res.email,
      emailVerified: Boolean(res.emailVerified),
      ...(resolvedPhoneHash ? { phoneHash: resolvedPhoneHash } : {}),
      ...(resolvedPhoneMasked ? { phoneMasked: resolvedPhoneMasked } : {}),
      registrationCompleted: Boolean(
        res.registrationCompleted || existingLocal?.registrationCompleted
      ),
      pinLength: 6,
      createdAt: res.createdAt || existingLocal?.createdAt || new Date().toISOString(),
    };
    if (hasVault && res.vaultStatus !== 'seal_failed') {
      upsertLocalIdentity(localMeta, true);
      await ctx.unlockWithLocalIdentity(localMeta, undefined, {
        skipPinCheckIfAuthed: true,
      });
      return;
    }
    ctx.ui.openUnifiedOnboardingAfterEmailAuth(
      {
        uid: res.uid,
        talk2tmId: res.talk2tmId,
        createdAt: localMeta.createdAt,
        displayName: localMeta.displayName,
        email: res.email,
        emailVerified: Boolean(res.emailVerified),
        needsPinSetup: true,
        registrationCompleted: Boolean(localMeta.registrationCompleted),
        username: localMeta.username,
        phoneHash: localMeta.phoneHash,
        phoneMasked: localMeta.phoneMasked,
        vaultError: res.vaultError,
        existingLocalIdentity: existingLocal,
      },
      {
        onCompleted: async (identity, pin) => {
          await ctx.unlockWithLocalIdentity(identity, pin, {
            skipPinCheckIfAuthed: true,
            vaultVerified: Boolean(pin),
          });
        },
      }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Confirma o teu e-mail')) {
      ctx.ui.promptEmailLinkConfirmation();
      if (explicitEmail) {
        throw err;
      }
      return;
    }
    ctx.setPendingEmailLinkHref(null);
    ctx.ui.showLockView();
    ctx.ui.showTemporaryNotice(msg || t('err.activationLinkExpired'));
    if (explicitEmail) {
      throw err;
    }
  }
}

export async function handleGoogleOneClickAuthFlow(ctx: AuthOnboardingContext): Promise<void> {
  ctx.ui.closeGoogleOnboardingWizard();
  if (ctx.getCurrentSession() || getCurrentAuthUser()) {
    await ctx.closeCurrentSessionBeforeAccountChange();
  }
  const authRes = await signInWithGooglePopupAccount();
  const prog = getLocalOnboardingProgress(authRes.uid);
  if (!authRes.needsPinSetup && authRes.existingLocalIdentity && prog?.completed) {
    await ctx.unlockWithLocalIdentity(authRes.existingLocalIdentity, undefined, {
      skipPinCheckIfAuthed: true,
    });
    return;
  }

  ctx.ui.openGoogleOnboardingAfterAuth(authRes, {
    onCompleted: async (identity, pin) => {
      await ctx.unlockWithLocalIdentity(identity, pin, {
        skipPinCheckIfAuthed: true,
      });
    },
  });
}

export async function handleLoginWithIdentifierFlow(
  ctx: AuthOnboardingContext,
  params: {
    identifier: string;
    pin: string;
    rememberOnDevice: boolean;
  }
): Promise<void> {
  const res = await loginWithIdentifierAndPin(params);
  await ctx.unlockWithLocalIdentity(res.identity, params.pin.trim(), {
    ephemeral: !res.rememberOnDevice,
  });
  if (!res.rememberOnDevice && res.identity.emailVerified) {
    ctx.ui.showTemporaryNotice(t('login.ephemeralNotice'));
  }
}

export async function handleCreateIdentityFlow(
  ctx: AuthOnboardingContext,
  params: {
    username: string;
    phone: string;
    email: string;
    pin: string;
  }
): Promise<{ talk2tmId: string; e164Phone: string; email: string; emailVerified: boolean }> {
  const result = await registerAccountWithEmail(params);

  const pendingRef = getPendingReferralCode();
  if (pendingRef) {
    clearPendingReferralCode();
    void attributeRegistrationReferral({
      newUid: result.identity.uid,
      newTalk2tmId: result.identity.talk2tmId,
      referralCode: pendingRef,
    }).catch(() => {});
  }

  await ctx.unlockWithLocalIdentity(result.identity, params.pin.trim());

  return {
    talk2tmId: result.identity.talk2tmId,
    e164Phone: result.e164Phone,
    email: result.email,
    emailVerified: result.emailVerified,
  };
}

export async function handleCheckEmailActivationFlow(
  ctx: AuthOnboardingContext,
  _options?: { silent?: boolean }
): Promise<{ verified: boolean }> {
  const baseIdentity = ctx.getPendingActivationIdentity() || getLocalIdentity();
  const pin = ctx.getPendingActivationPin() || undefined;
  if (!getFirebaseAuth()?.currentUser && baseIdentity && pin) {
    await authenticateVaultIdentity(baseIdentity, pin, {
      persistLocally: !ctx.getIsEphemeralSession(),
    }).catch(() => null);
  }

  const status = await checkCurrentEmailActivation();
  if (!status.verified) {
    return { verified: false };
  }

  ctx.setPendingActivationIdentity(null);
  ctx.setPendingActivationPin(null);

  const session = ctx.getCurrentSession();
  if (session) {
    session.emailVerified = true;
    if (!ctx.getIsEphemeralSession()) {
      saveSession(session);
    }
  }

  if (ctx.ui.isConnectViewActive()) {
    ctx.ui.hideEmailActivationGate();
    ctx.ui.showTemporaryNotice(t('activation.confirmedInAppNotice'));
    ctx.startMediaCoordinatorIfEligible(session);
    ctx.surfacePendingAlertsAfterGate();
    ctx.syncUnifiedAppBadge();
    return { verified: true };
  }

  if (baseIdentity) {
    await ctx.unlockWithLocalIdentity({ ...baseIdentity, emailVerified: true }, pin);
  } else {
    ctx.ui.showLockView();
    ctx.ui.showTemporaryNotice(t('activation.confirmedNotice'));
  }
  return { verified: true };
}

export async function handleResendActivationEmailFlow(
  ctx: AuthOnboardingContext
): Promise<{ alreadyVerified: boolean; email: string }> {
  const res = await resendEmailActivationLink();
  if (res.alreadyVerified) {
    await handleCheckEmailActivationFlow(ctx, { silent: false });
  }
  return res;
}

export async function handleCancelPendingActivationFlow(
  ctx: AuthOnboardingContext
): Promise<void> {
  ctx.setPendingActivationIdentity(null);
  ctx.setPendingActivationPin(null);
  ctx.ui.hideEmailActivationGate();
  if (ctx.ui.isConnectViewActive()) {
    await ctx.closeCurrentSessionBeforeAccountChange();
  }
  ctx.ui.showLockView();
}

export async function handleCompleteInAppPasswordResetFlow(
  ctx: AuthOnboardingContext,
  params: {
    oobCode: string;
    newPin: string;
  }
): Promise<void> {
  await ctx.closeCurrentSessionBeforeAccountChange();
  const identity = await completePasswordResetInApp(params);
  await ctx.unlockWithLocalIdentity(identity, params.newPin.trim());
}

export async function handleChangeLocalPinFlow(
  ctx: AuthOnboardingContext,
  currentPin: string,
  newPin: string
): Promise<void> {
  const session = ctx.getCurrentSession();
  if (!session) {
    throw new Error(t('app.activeSessionRequired'));
  }
  const uid = session.userId;
  const cleanNewPin = newPin.trim();
  const localAcc = getAllLocalIdentities().find((a) => a.uid === uid) || null;
  if (!localAcc?.vaultCiphertext && getDefaultVaultProvider().hasVault(uid)) {
    // Conta limpa (Opção A / VaultProvider): rotação exclusivamente local, sem tocar Auth nem loginDirectory
    await rotateCleanLocalPin({
      uid,
      currentPin,
      newPin: cleanNewPin,
      newPinConfirm: cleanNewPin,
    });
    ctx.setActiveUnlockPin(cleanNewPin);
    return;
  }
  const updated = await updateLocalPinForAccount(uid, currentPin, cleanNewPin);
  ctx.setActiveUnlockPin(cleanNewPin);
  if (!ctx.getIsEphemeralSession()) {
    void syncPortableAuthInBackground(updated, cleanNewPin);
  }
}

export async function handleDeleteOwnAccountFlow(
  ctx: AuthOnboardingContext,
  currentPin: string
): Promise<void> {
  const session = ctx.getCurrentSession();
  if (!session || !session.talk2tmId) {
    throw new Error(t('safety.errCannotDeleteLegacy'));
  }
  const uid = session.userId;
  const convIds = Array.from(
    new Set([
      ...ctx.getHubConversationIds(),
      ...(session.conversationId ? [session.conversationId] : []),
    ])
  );

  ctx.abortActiveDatingPhotoUpload();
  await deleteOwnAccountCompletely({
    uid,
    currentPin,
    conversationIds: convIds,
  });

  clearReloadDraft();
  ctx.resetSessionStateForSwitch();

  const monitor = getMonitorContext();
  if (monitor && monitor.userId === uid) {
    clearMonitorContext();
  }

  const auth = getFirebaseAuth();
  if (auth?.currentUser) {
    await signOut(auth).catch(() => {});
  }

  ctx.ui.hideAllPrimaryViews();
  ctx.ui.showLockView();
  ctx.ui.showTemporaryNotice(t('safety.deleteAccountDoneNotice'));
}
