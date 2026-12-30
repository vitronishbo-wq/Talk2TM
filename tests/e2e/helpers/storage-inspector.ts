/**
 * Browser storage, DOM, Service Worker, CacheStorage, and network leak inspection helpers
 * for Talk2TM multi-account isolation E2E tests.
 */
import type { Page, Request, Response } from '@playwright/test';

export interface IndexedDbDump {
  name: string;
  version?: number;
  stores: Record<string, string[]>;
}

export interface CacheStorageDump {
  name: string;
  entries: Array<{ url: string; contentType: string; bodySnippet: string }>;
}

export interface ServiceWorkerDump {
  scope: string;
  activeScriptUrl: string | null;
  activeState: string | null;
  waitingScriptUrl: string | null;
}

export interface IsolationSnapshot {
  capturedAt: string;
  url: string;
  domText: string;
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
  indexedDB: IndexedDbDump[];
  serviceWorkers: ServiceWorkerDump[];
  cacheStorage: CacheStorageDump[];
}

export interface NetworkEvent {
  timestamp: number;
  method: string;
  url: string;
  resourceType: string;
  postData?: string | null;
  status?: number;
}

export function attachNetworkRecorder(page: Page): {
  events: NetworkEvent[];
  clear: () => void;
  mark: () => number;
  since: (index: number) => NetworkEvent[];
  findLeaks: (markers: string[], startIndex?: number) => NetworkEvent[];
} {
  const events: NetworkEvent[] = [];

  const onRequest = (req: Request) => {
    events.push({
      timestamp: Date.now(),
      method: req.method(),
      url: req.url(),
      resourceType: req.resourceType(),
      postData: req.postData() || null,
    });
  };

  const onResponse = (res: Response) => {
    const req = res.request();
    const match = [...events].reverse().find((e) => e.url === req.url() && e.method === req.method() && e.status === undefined);
    if (match) {
      match.status = res.status();
    }
  };

  page.on('request', onRequest);
  page.on('response', onResponse);

  return {
    events,
    clear: () => {
      events.length = 0;
    },
    mark: () => events.length,
    since: (index: number) => events.slice(index),
    findLeaks: (markers: string[], startIndex = 0) => {
      const normalized = markers.filter((m) => m && m.trim().length > 0);
      return events.slice(startIndex).filter((evt) => {
        const hay = `${evt.url}\n${evt.postData || ''}`;
        return normalized.some((marker) => hay.includes(marker));
      });
    },
  };
}

export async function captureIsolationSnapshot(page: Page): Promise<IsolationSnapshot> {
  return await page.evaluate(async () => {
    const serializeValue = (val: unknown): string => {
      try {
        return JSON.stringify(val, (_k, v) => {
          if (v instanceof ArrayBuffer) return `[ArrayBuffer:${v.byteLength}]`;
          if (ArrayBuffer.isView(v)) return `[TypedArray:${v.byteLength}]`;
          return v;
        });
      } catch {
        return String(val);
      }
    };

    const readStorage = (s: Storage | undefined): Record<string, string> => {
      const out: Record<string, string> = {};
      if (!s) return out;
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        if (k !== null) out[k] = s.getItem(k) ?? '';
      }
      return out;
    };

    const dumpIndexedDB = async (): Promise<
      Array<{ name: string; version?: number; stores: Record<string, string[]> }>
    > => {
      if (typeof indexedDB === 'undefined') return [];
      const dbInfos =
        typeof indexedDB.databases === 'function'
          ? await indexedDB.databases().catch(() => [])
          : [{ name: 'talk2tm_local_v1', version: undefined }];

      const results: Array<{ name: string; version?: number; stores: Record<string, string[]> }> = [];
      for (const info of dbInfos) {
        if (!info.name) continue;
        const stores: Record<string, string[]> = {};
        let openedVersion: number | undefined = info.version;
        await new Promise<void>((resolve) => {
          const req = indexedDB.open(info.name!);
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
          req.onsuccess = () => {
            const db = req.result;
            openedVersion = db.version;
            const storeNames = Array.from(db.objectStoreNames);
            if (storeNames.length === 0) {
              db.close();
              resolve();
              return;
            }
            let pending = storeNames.length;
            const finishStore = () => {
              pending -= 1;
              if (pending <= 0) {
                db.close();
                resolve();
              }
            };
            for (const storeName of storeNames) {
              try {
                const tx = db.transaction(storeName, 'readonly');
                const getAll = tx.objectStore(storeName).getAll();
                getAll.onsuccess = () => {
                  const rows = Array.isArray(getAll.result) ? getAll.result : [];
                  stores[storeName] = rows.map((row) => serializeValue(row));
                  finishStore();
                };
                getAll.onerror = () => finishStore();
              } catch {
                finishStore();
              }
            }
          };
        });
        results.push({ name: info.name, version: openedVersion, stores });
      }
      return results;
    };

    const dumpServiceWorkers = async (): Promise<
      Array<{
        scope: string;
        activeScriptUrl: string | null;
        activeState: string | null;
        waitingScriptUrl: string | null;
      }>
    > => {
      if (!('serviceWorker' in navigator)) return [];
      const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
      return regs.map((r) => ({
        scope: r.scope,
        activeScriptUrl: r.active?.scriptURL ?? null,
        activeState: r.active?.state ?? null,
        waitingScriptUrl: r.waiting?.scriptURL ?? null,
      }));
    };

    const dumpCacheStorage = async (): Promise<
      Array<{
        name: string;
        entries: Array<{ url: string; contentType: string; bodySnippet: string }>;
      }>
    > => {
      if (typeof caches === 'undefined') return [];
      const names = await caches.keys().catch(() => []);
      const out: Array<{
        name: string;
        entries: Array<{ url: string; contentType: string; bodySnippet: string }>;
      }> = [];
      for (const name of names) {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        const entries: Array<{ url: string; contentType: string; bodySnippet: string }> = [];
        for (const req of requests) {
          const resp = await cache.match(req);
          const contentType = resp?.headers.get('content-type') || '';
          const isText =
            contentType.includes('text/') ||
            contentType.includes('json') ||
            contentType.includes('javascript') ||
            contentType.includes('svg') ||
            contentType === '';
          let bodySnippet = '';
          if (resp && isText) {
            bodySnippet = (await resp.clone().text().catch(() => '')).slice(0, 8192);
          }
          entries.push({ url: req.url, contentType, bodySnippet });
        }
        out.push({ name, entries });
      }
      return out;
    };

    const [indexedDBDump, serviceWorkers, cacheStorage] = await Promise.all([
      dumpIndexedDB(),
      dumpServiceWorkers(),
      dumpCacheStorage(),
    ]);

    return {
      capturedAt: new Date().toISOString(),
      url: window.location.href,
      domText: document.body?.innerText || '',
      localStorage: readStorage(window.localStorage),
      sessionStorage: readStorage(window.sessionStorage),
      indexedDB: indexedDBDump,
      serviceWorkers,
      cacheStorage,
    };
  });
}

export interface MarkerHit {
  layer: 'DOM' | 'localStorage' | 'sessionStorage' | 'IndexedDB' | 'CacheStorage';
  location: string;
  marker: string;
}

export function scanSnapshotForMarkers(
  snapshot: IsolationSnapshot,
  markers: string[]
): MarkerHit[] {
  const cleanMarkers = markers.filter((m) => m && m.trim().length > 0);
  const hits: MarkerHit[] = [];

  for (const marker of cleanMarkers) {
    if (snapshot.domText.includes(marker)) {
      hits.push({ layer: 'DOM', location: 'document.body.innerText', marker });
    }
    for (const [k, v] of Object.entries(snapshot.localStorage)) {
      if (k.includes(marker) || v.includes(marker)) {
        hits.push({ layer: 'localStorage', location: k, marker });
      }
    }
    for (const [k, v] of Object.entries(snapshot.sessionStorage)) {
      if (k.includes(marker) || v.includes(marker)) {
        hits.push({ layer: 'sessionStorage', location: k, marker });
      }
    }
    for (const db of snapshot.indexedDB) {
      for (const [storeName, rows] of Object.entries(db.stores)) {
        if (rows.some((row) => row.includes(marker))) {
          hits.push({ layer: 'IndexedDB', location: `${db.name}/${storeName}`, marker });
        }
      }
    }
    for (const cache of snapshot.cacheStorage) {
      for (const entry of cache.entries) {
        if (entry.url.includes(marker) || entry.bodySnippet.includes(marker)) {
          hits.push({ layer: 'CacheStorage', location: `${cache.name}:${entry.url}`, marker });
        }
      }
    }
  }

  return hits;
}

export function assertNoApiPayloadsInCacheStorage(snapshot: IsolationSnapshot): string[] {
  const forbiddenPatterns = [
    'firestore.googleapis.com',
    'identitytoolkit.googleapis.com',
    'securetoken.googleapis.com',
    ':8080/v1/',
    ':9099/',
    '/api/',
    'supabase.co',
  ];
  const violations: string[] = [];
  for (const cache of snapshot.cacheStorage) {
    for (const entry of cache.entries) {
      if (forbiddenPatterns.some((pat) => entry.url.includes(pat))) {
        violations.push(`${cache.name}: ${entry.url}`);
      }
    }
  }
  return violations;
}
