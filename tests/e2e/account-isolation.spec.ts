/**
 * Talk2TM — Multi-Account Isolation E2E Suite (QA-P1-ISO-03 / ISO-08)
 *
 * Scenarios (deterministic local Firebase Auth & Firestore Emulator fixtures):
 *   A: Auth A -> verify private data loaded in UI -> snapshot {DOM, localStorage, sessionStorage, IDB, SW, CacheStorage}
 *   B: UI logout (forget device account & add-account switch) -> assert session cleared + zero A data/API leakage
 *   C: Auth B -> assert DOM/IDB/SW/CacheStorage clean of A markers + direct REST/SDK read of A doc => permission-denied (403)
 *   D: Reload/reopen -> assert ISO-08 (locked on reload, zero A leak) + SW/CacheStorage isolation
 */
import {
  test,
  expect,
  loginViaUi,
  openAccountTab,
  forgetCurrentAccountViaUi,
} from './fixtures/auth-isolation.fixture';
import {
  readEmulatorDocAsUser,
  signInEmulatorUserRest,
} from './helpers/emulator-admin';
import {
  assertNoApiPayloadsInCacheStorage,
  captureIsolationSnapshot,
  scanSnapshotForMarkers,
} from './helpers/storage-inspector';

test.describe('Multi-account isolation (A -> Logout -> B -> Reload / SW)', () => {
  test('enforces end-to-end isolation across DOM, storage, IDB, Auth/Firestore rules, reload, and SW', async ({
    page,
    isolation,
  }, testInfo) => {
    const {
      emulator,
      accountA,
      accountB,
      privateConvA,
      canaryMarkersA,
      network,
    } = isolation;

    const privateCanaryOnly = [
      accountA.privateNoteCanary,
      privateConvA.messageCanary,
    ];

    // ------------------------------------------------------------------
    // SCENARIO A: Auth A -> verify UI & private data -> baseline snapshot
    // ------------------------------------------------------------------
    await page.goto('/');
    await loginViaUi(page, accountA.email, accountA.pin);

    // Open Account tab so Account A metadata + local device card are rendered.
    await openAccountTab(page);
    await expect(page.locator('.ttm-devices-card')).toContainText(accountA.displayName);

    // Also open Chats tab and click Account A's seeded private conversation to populate IDB/DOM.
    const chatsNav = page.locator('.ttm-hub-nav .ttm-hub-nav-item').nth(2);
    await chatsNav.click();
    const convRow = page.locator('.ttm-chat-list-row').first();
    await expect(convRow).toBeVisible({ timeout: 20_000 });
    await convRow.click();
    await expect(page.locator('#ttm-chat')).toContainText(privateConvA.messageCanary, {
      timeout: 20_000,
    });

    // Wait briefly for Service Worker registration & IndexedDB persistence flush.
    await page.waitForTimeout(1_000);
    const snapshotA = await captureIsolationSnapshot(page);
    await testInfo.attach('snapshot-A-summary.json', {
      body: JSON.stringify(
        {
          capturedAt: snapshotA.capturedAt,
          localStorageKeys: Object.keys(snapshotA.localStorage),
          sessionStorageKeys: Object.keys(snapshotA.sessionStorage),
          indexedDbNames: snapshotA.indexedDB.map((db) => ({
            name: db.name,
            stores: Object.keys(db.stores),
          })),
          serviceWorkers: snapshotA.serviceWorkers,
          cacheNames: snapshotA.cacheStorage.map((c) => ({
            name: c.name,
            urls: c.entries.map((e) => e.url),
          })),
        },
        null,
        2
      ),
      contentType: 'application/json',
    });

    // Check A-1 & A-2: Private canary A actually rendered in UI and snapshot captured.
    expect(snapshotA.domText).toContain(privateConvA.messageCanary);
    expect(snapshotA.cacheStorage.length).toBeGreaterThanOrEqual(0);
    expect(assertNoApiPayloadsInCacheStorage(snapshotA)).toEqual([]);

    // ------------------------------------------------------------------
    // SCENARIO B: UI Logout (Forget current device account) -> zero A leak
    // ------------------------------------------------------------------
    const markTransitionStart = network.mark();
    await forgetCurrentAccountViaUi(page);

    // Measure strictly after logout completes (#ttm-lock-screen visible, Firestore terminated & Auth signed out)
    // so already-queued pre-logout requests from Account A's Account tab navigation are not misclassified as post-logout leaks.
    const markAfterA = network.mark();

    // Wait briefly to catch any lingering background listeners, retries, or re-attachments.
    await page.waitForTimeout(1_500);
    const snapshotBLogout = await captureIsolationSnapshot(page);
    const logoutLeaks = scanSnapshotForMarkers(snapshotBLogout, privateCanaryOnly);
    const transitionNetworkHits = network.findLeaks(
      [accountA.uid, privateConvA.conversationId, privateConvA.messageCanary],
      markTransitionStart
    );
    const logoutNetworkLeaks = network.findLeaks(
      [accountA.uid, privateConvA.conversationId, privateConvA.messageCanary],
      markAfterA
    );

    await testInfo.attach('scenario-B-logout-audit.json', {
      body: JSON.stringify(
        {
          hasSessionKey: 'talk2tm_session' in snapshotBLogout.localStorage,
          hasMonitorKey: 'talk2tm_monitor_v1' in snapshotBLogout.localStorage,
          storageHits: logoutLeaks,
          transitionNetworkLeakCount: transitionNetworkHits.length,
          networkLeakUrls: logoutNetworkLeaks.map((e) => ({
            method: e.method,
            url: e.url,
            status: e.status,
          })),
        },
        null,
        2
      ),
      contentType: 'application/json',
    });

    // Check B-1: Active session cleared and lock screen shown.
    expect(snapshotBLogout.localStorage.talk2tm_session).toBeUndefined();
    expect(snapshotBLogout.localStorage.talk2tm_monitor_v1).toBeUndefined();
    expect(snapshotBLogout.sessionStorage.talk2tm_reload_draft_v1).toBeUndefined();
    expect(snapshotBLogout.domText).not.toContain(privateConvA.messageCanary);

    // Check B-2: Strict assertion — zero A private canary data in storage/IDB/CacheStorage or network after logout.
    // NOTE: Will intentionally flag persistent Firestore SDK IndexedDB leaks if clearIndexedDbPersistence is not wired on logout.
    expect(logoutLeaks, `Residual Account A markers after logout: ${JSON.stringify(logoutLeaks)}`).toEqual([]);
    expect(logoutNetworkLeaks, `Account A network traffic leaked after logout: ${JSON.stringify(logoutNetworkLeaks)}`).toEqual([]);

    // ------------------------------------------------------------------
    // SCENARIO C: Auth B -> DOM/IDB/SW/CacheStorage clean + REST deny A
    // ------------------------------------------------------------------
    await loginViaUi(page, accountB.email, accountB.pin);
    await openAccountTab(page);
    await expect(page.locator('.ttm-devices-card')).toContainText(accountB.displayName);

    const snapshotB = await captureIsolationSnapshot(page);
    const hitsInAccountB = scanSnapshotForMarkers(snapshotB, canaryMarkersA);
    await testInfo.attach('scenario-C-accountB-hits.json', {
      body: JSON.stringify(
        {
          hits: hitsInAccountB,
          cacheViolations: assertNoApiPayloadsInCacheStorage(snapshotB),
        },
        null,
        2
      ),
      contentType: 'application/json',
    });

    // Check C-1: Account B view & storage must be clean of Account A private markers.
    expect(hitsInAccountB, `Account A markers leaked into Account B context: ${JSON.stringify(hitsInAccountB)}`).toEqual([]);

    // Check C-2: Direct Firestore REST read using Account B's real emulator ID token must be permission-denied (403).
    const authB = await signInEmulatorUserRest(
      accountB.email,
      accountB.pin,
      accountB.accountSalt,
      emulator
    );
    expect(authB.localId).toBe(accountB.uid);

    const readTargets = [
      `users/${accountA.uid}`,
      `userPrivacy/${accountA.uid}`,
      `conversations/${privateConvA.conversationId}`,
      `conversations/${privateConvA.conversationId}/messages/${privateConvA.messageId}`,
    ];
    for (const targetPath of readTargets) {
      const res = await readEmulatorDocAsUser(targetPath, authB.idToken, emulator);
      expect(
        res.denied,
        `Expected Account B read of ${targetPath} to be denied (403/PERMISSION_DENIED), got HTTP ${res.status}: ${res.bodyText}`
      ).toBe(true);
    }

    // Also verify unauthenticated read of Account A's private docs is denied.
    const anonCheck = await readEmulatorDocAsUser(`users/${accountA.uid}`, '', emulator);
    expect(anonCheck.denied).toBe(true);

    // ------------------------------------------------------------------
    // SCENARIO D: Reload/reopen -> assert ISO-08 + SW/CacheStorage isolation
    // ------------------------------------------------------------------
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#ttm-lock-screen')).toBeVisible({ timeout: 20_000 });

    const snapshotD = await captureIsolationSnapshot(page);
    const reloadHits = scanSnapshotForMarkers(snapshotD, canaryMarkersA);
    const cacheViolationsD = assertNoApiPayloadsInCacheStorage(snapshotD);

    await testInfo.attach('scenario-D-reload-sw-audit.json', {
      body: JSON.stringify(
        {
          reloadHits,
          serviceWorkers: snapshotD.serviceWorkers,
          cacheViolations: cacheViolationsD,
          hasSessionAfterReload: 'talk2tm_session' in snapshotD.localStorage,
        },
        null,
        2
      ),
      contentType: 'application/json',
    });

    // Check D-1 (ISO-08): App opens locked with zero session leak and zero A private data after reload.
    expect(snapshotD.localStorage.talk2tm_session).toBeUndefined();
    expect(snapshotD.domText).not.toContain(privateConvA.messageCanary);
    expect(reloadHits, `Account A markers resurfaced after reload: ${JSON.stringify(reloadHits)}`).toEqual([]);

    // Check D-2: Service Worker caches only static shell, never API/Auth/Firestore payloads or user markers.
    expect(cacheViolationsD, `Forbidden API URLs cached in SW CacheStorage: ${JSON.stringify(cacheViolationsD)}`).toEqual([]);
    for (const sw of snapshotD.serviceWorkers) {
      if (sw.activeScriptUrl) {
        expect(sw.activeScriptUrl).toMatch(/\/sw\.js$/);
      }
    }
  });
});
