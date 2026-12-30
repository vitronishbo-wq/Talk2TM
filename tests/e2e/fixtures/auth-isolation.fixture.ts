/**
 * Isolated Playwright auth fixtures for Talk2TM multi-account isolation E2E tests.
 * Seeds Account A, Account B, and an observer Peer into local Firebase Auth/Firestore emulators.
 */
import { test as base, expect, type Page } from '@playwright/test';
import {
  clearEmulators,
  getEmulatorConfig,
  seedIsolatedAccount,
  seedPrivateConversation,
  type EmulatorConfig,
  type SeededAccount,
  type SeededConversation,
} from '../helpers/emulator-admin';
import {
  attachNetworkRecorder,
  type NetworkEvent,
} from '../helpers/storage-inspector';

export interface IsolatedFixturesData {
  emulator: EmulatorConfig;
  accountA: SeededAccount;
  accountB: SeededAccount;
  peerOfA: SeededAccount;
  privateConvA: SeededConversation;
  canaryMarkersA: string[];
  network: {
    events: NetworkEvent[];
    clear: () => void;
    mark: () => number;
    since: (index: number) => NetworkEvent[];
    findLeaks: (markers: string[], startIndex?: number) => NetworkEvent[];
  };
}

export async function loginViaUi(page: Page, identifier: string, pin: string): Promise<void> {
  const lockScreen = page.locator('#ttm-lock-screen');
  await expect(lockScreen).toBeVisible();

  const identifierInput = page.locator('#ttm-login-identifier');
  if (!(await identifierInput.isVisible())) {
    const contingencyBtn = page.locator('.ttm-lock-contingency-btn');
    await expect(contingencyBtn).toBeVisible();
    await contingencyBtn.click();
  }

  await expect(identifierInput).toBeVisible();
  await identifierInput.fill(identifier);

  const pinInput = page.locator('#ttm-login-pin');
  await expect(pinInput).toBeVisible();
  await pinInput.fill(pin);

  await page.locator('.ttm-lock-submit-btn').click();
  await expect(page.locator('.ttm-hub-nav')).toBeVisible({ timeout: 20_000 });
}

export async function openAccountTab(page: Page): Promise<void> {
  const navItems = page.locator('.ttm-hub-nav .ttm-hub-nav-item');
  await expect(navItems.nth(3)).toBeVisible();
  await navItems.nth(3).click();
  await expect(page.locator('.ttm-devices-card')).toBeVisible();
}

export async function logoutViaAddAccountUi(page: Page): Promise<void> {
  await openAccountTab(page);
  await page.locator('.ttm-devices-add-btn').click();
  await expect(page.locator('#ttm-lock-screen')).toBeVisible({ timeout: 15_000 });
}

export async function forgetCurrentAccountViaUi(page: Page): Promise<void> {
  await openAccountTab(page);
  const removeBtn = page.locator('.ttm-device-row.is-active .ttm-device-remove-btn').first();
  await expect(removeBtn).toBeVisible();
  await removeBtn.click();
  await expect(removeBtn).toHaveClass(/is-confirming/);
  await removeBtn.click();
  await expect(page.locator('#ttm-lock-screen')).toBeVisible({ timeout: 15_000 });
}

export const test = base.extend<{ isolation: IsolatedFixturesData }>({
  isolation: async ({ page }, use) => {
    const emulator = getEmulatorConfig();
    await clearEmulators(emulator);

    const runTag = `${Date.now()}`;
    const accountA = await seedIsolatedAccount(
      {
        uid: 'e2e_account_a',
        email: 'alice.e2e@talk2tm.test',
        username: 'alice_e2e',
        displayName: 'Alice E2E',
        talk2tmId: 'TM-E2EA-1001',
        pin: '135790',
        privateNoteCanary: `CANARY_PRIV_A_${runTag}`,
      },
      emulator
    );

    const peerOfA = await seedIsolatedAccount(
      {
        uid: 'e2e_peer_observer_z',
        email: 'peer.e2e@talk2tm.test',
        username: 'peer_e2e',
        displayName: 'Peer E2E',
        talk2tmId: 'TM-E2EP-2002',
        pin: '246801',
        privateNoteCanary: `CANARY_PEER_${runTag}`,
      },
      emulator
    );

    const accountB = await seedIsolatedAccount(
      {
        uid: 'e2e_account_b',
        email: 'bob.e2e@talk2tm.test',
        username: 'bob_e2e',
        displayName: 'Bob E2E',
        talk2tmId: 'TM-E2EB-3003',
        pin: '975310',
        privateNoteCanary: `CANARY_PRIV_B_${runTag}`,
      },
      emulator
    );

    const privateConvA = await seedPrivateConversation(
      accountA,
      peerOfA,
      `CANARY_MSG_A_${runTag}_SECRET`,
      emulator
    );

    const canaryMarkersA = [
      accountA.privateNoteCanary,
      privateConvA.messageCanary,
      accountA.talk2tmId,
      accountA.uid,
    ];

    const network = attachNetworkRecorder(page);

    await use({
      emulator,
      accountA,
      accountB,
      peerOfA,
      privateConvA,
      canaryMarkersA,
      network,
    });

    await clearEmulators(emulator).catch(() => {});
  },
});

export { expect };
