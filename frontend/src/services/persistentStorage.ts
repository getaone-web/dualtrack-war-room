import type {
  ColorConvention,
  HoldingRecord,
  LeftSideRule1Item,
  Rule1GlobalParams,
  ThemeMode,
  WarRoomSnapshot,
} from '../types/warRoom';

const PREFS_LS_KEY = 'dualtrack_prefs_v2';
const LEGACY_LS_KEY = 'dualtrack_warroom_v1';
const SNAPSHOT_LS_KEY = 'dualtrack_snapshot_cache_v1';
const SHARED_GEMINI_KEY_LS = 'stockpulse_gemini_api_key_v1';
const SHARED_GEMINI_MODEL_LS = 'stockpulse_gemini_model_v1';

const IDB_NAME = 'DualTrackWarRoomDB';
const IDB_STORE = 'kv';
const IDB_PREFS_KEY = 'prefs';

const CACHE_NAME = 'dualtrack-prefs-cache-v1';
const CACHE_REQ_URL = '/__dualtrack_prefs_v2.json';

export interface PersistedPrefs {
  theme: ThemeMode;
  colorConvention: ColorConvention;
  rule1GlobalsOverride?: Rule1GlobalParams;
  rule1StockOverrides: Record<
    string,
    Partial<Pick<LeftSideRule1Item, 'normalizedEps' | 'cagr5Y' | 'fairPe'>>
  >;
  totalCapitalTwd: number;
  usdTwdRate: number;
  holdings: HoldingRecord[];
  gasUrl: string;
  gasToken: string;
  workerUrl: string;
  browserNotifyEnabled: boolean;
  geminiApiKey: string;
  geminiModel: string;
  updatedAt: number;
}

export interface StorageHealth {
  localStorageOk: boolean;
  idbOk: boolean;
  cacheOk: boolean;
  restoredFromBackup: boolean;
}

export interface ConfigTransferBundle {
  v: 1;
  gasUrl?: string;
  gasToken?: string;
  workerUrl?: string;
  geminiApiKey?: string;
  geminiModel?: string;
}

function hasCredentials(p: Partial<PersistedPrefs> | null | undefined): boolean {
  if (!p) return false;
  return Boolean(
    p.gasUrl ||
      p.gasToken ||
      p.workerUrl ||
      p.geminiApiKey ||
      (p.holdings && p.holdings.length > 0)
  );
}

export function loadPrefsSync(): {
  prefs: Partial<PersistedPrefs> | null;
  snapshot: WarRoomSnapshot | null;
  localStorageOk: boolean;
} {
  if (typeof window === 'undefined') {
    return { prefs: null, snapshot: null, localStorageOk: false };
  }

  let localStorageOk = true;
  let prefs: Partial<PersistedPrefs> | null = null;
  let snapshot: WarRoomSnapshot | null = null;

  try {
    const testKey = '__dt_ls_probe__';
    window.localStorage.setItem(testKey, '1');
    window.localStorage.removeItem(testKey);

    const rawPrefs = window.localStorage.getItem(PREFS_LS_KEY);
    if (rawPrefs) {
      prefs = JSON.parse(rawPrefs) as Partial<PersistedPrefs>;
    } else {
      // Migrate from legacy v1 blob
      const rawLegacy = window.localStorage.getItem(LEGACY_LS_KEY);
      if (rawLegacy) {
        const parsed = JSON.parse(rawLegacy) as {
          state?: Partial<PersistedPrefs> & { snapshot?: WarRoomSnapshot };
        };
        if (parsed?.state) {
          const { snapshot: legacySnap, ...rest } = parsed.state;
          prefs = rest;
          if (legacySnap) snapshot = legacySnap;
        }
      }
    }

    // Reuse Gemini key/model from my-stock-terminal if on the same origin and empty here
    const sharedKey = window.localStorage.getItem(SHARED_GEMINI_KEY_LS);
    const sharedModel = window.localStorage.getItem(SHARED_GEMINI_MODEL_LS);
    if (sharedKey && (!prefs || !prefs.geminiApiKey)) {
      prefs = { ...(prefs ?? {}), geminiApiKey: sharedKey };
    }
    if (sharedModel && (!prefs || !prefs.geminiModel)) {
      prefs = { ...(prefs ?? {}), geminiModel: sharedModel };
    }

    if (!snapshot) {
      const rawSnap = window.localStorage.getItem(SNAPSHOT_LS_KEY);
      if (rawSnap) {
        snapshot = JSON.parse(rawSnap) as WarRoomSnapshot;
      }
    }
  } catch {
    localStorageOk = false;
  }

  return { prefs, snapshot, localStorageOk };
}

export function saveSnapshotCache(snapshot: WarRoomSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SNAPSHOT_LS_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore quota errors on large snapshot cache; credentials remain untouched
  }
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function writeIdbPrefs(prefs: PersistedPrefs): Promise<boolean> {
  try {
    const db = await openIdb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(prefs, IDB_PREFS_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    });
  } catch {
    return false;
  }
}

async function readIdbPrefs(): Promise<Partial<PersistedPrefs> | null> {
  try {
    const db = await openIdb();
    return await new Promise<Partial<PersistedPrefs> | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_PREFS_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as Partial<PersistedPrefs>) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

async function writeCachePrefs(prefs: PersistedPrefs): Promise<boolean> {
  try {
    if (typeof caches === 'undefined') return false;
    const cache = await caches.open(CACHE_NAME);
    const resp = new Response(JSON.stringify(prefs), {
      headers: { 'Content-Type': 'application/json' },
    });
    await cache.put(CACHE_REQ_URL, resp);
    return true;
  } catch {
    return false;
  }
}

async function readCachePrefs(): Promise<Partial<PersistedPrefs> | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const cache = await caches.open(CACHE_NAME);
    const resp = await cache.match(CACHE_REQ_URL);
    if (!resp) return null;
    return (await resp.json()) as Partial<PersistedPrefs>;
  } catch {
    return null;
  }
}

export async function savePrefsDurable(
  prefs: PersistedPrefs
): Promise<{ localStorageOk: boolean; idbOk: boolean; cacheOk: boolean }> {
  let localStorageOk = false;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_LS_KEY, JSON.stringify(prefs));
      localStorageOk = true;
    } catch {
      localStorageOk = false;
    }
  }

  const [idbOk, cacheOk] = await Promise.all([
    writeIdbPrefs(prefs),
    writeCachePrefs(prefs),
  ]);

  return { localStorageOk, idbOk, cacheOk };
}

export async function loadPrefsAsyncFallback(): Promise<{
  bestBackup: Partial<PersistedPrefs> | null;
  idbOk: boolean;
  cacheOk: boolean;
}> {
  const [idbData, cacheData] = await Promise.all([readIdbPrefs(), readCachePrefs()]);
  const candidates = [idbData, cacheData].filter(
    (c): c is Partial<PersistedPrefs> => Boolean(c && hasCredentials(c))
  );
  candidates.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

  return {
    bestBackup: candidates[0] ?? null,
    idbOk: idbData !== null,
    cacheOk: cacheData !== null,
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

export function encodeConfigBundle(bundle: ConfigTransferBundle): string {
  const json = JSON.stringify(bundle);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return `DTWR1:${btoa(bin)}`;
}

export function decodeConfigBundle(raw: string): ConfigTransferBundle {
  const trimmed = raw.trim();
  const b64 = trimmed.startsWith('DTWR1:') ? trimmed.slice(6) : trimmed;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const json = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(json) as ConfigTransferBundle;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('無效的設定碼格式');
  }
  return parsed;
}
