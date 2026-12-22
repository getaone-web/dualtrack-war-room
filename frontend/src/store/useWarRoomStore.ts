import { create } from 'zustand';
import { INITIAL_SNAPSHOT } from '../data/initialSnapshot';
import { DEFAULT_GEMINI_MODEL, normalizeGeminiModel } from '../services/geminiService';
import {
  decodeConfigBundle,
  encodeConfigBundle,
  loadPrefsAsyncFallback,
  loadPrefsSync,
  requestPersistentStorage,
  savePrefsDurable,
  saveSnapshotCache,
  type PersistedPrefs,
  type StorageHealth,
} from '../services/persistentStorage';
import type {
  ColorConvention,
  HoldingRecord,
  IndustryEtfRadarItem,
  LeftSideRule1Item,
  LiveQuote,
  Rule1GlobalParams,
  TabKey,
  ThemeMode,
  WarRoomSnapshot,
} from '../types/warRoom';

interface WarRoomState {
  activeTab: TabKey;
  selectedSymbol: string | null;
  theme: ThemeMode;
  colorConvention: ColorConvention;

  snapshot: WarRoomSnapshot;
  quotes: Record<string, LiveQuote>;
  quotesUpdatedAt: string | null;
  isFetchingQuotes: boolean;
  industryRadar: IndustryEtfRadarItem[];
  industryRadarUpdatedAt: string | null;
  isLoadingIndustryRadar: boolean;

  rule1GlobalsOverride: Rule1GlobalParams;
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

  storageHealth: StorageHealth;

  setActiveTab: (tab: TabKey) => void;
  setSelectedSymbol: (symbol: string | null) => void;
  setTheme: (theme: ThemeMode) => void;
  setColorConvention: (conv: ColorConvention) => void;

  setSnapshot: (snapshot: WarRoomSnapshot) => void;
  resetSnapshotToBuiltin: () => void;
  setQuotes: (quotes: Record<string, LiveQuote>) => void;
  setIsFetchingQuotes: (loading: boolean) => void;
  setIndustryRadar: (items: IndustryEtfRadarItem[], updatedAt?: string) => void;
  setIsLoadingIndustryRadar: (loading: boolean) => void;

  setRule1Globals: (patch: Partial<Rule1GlobalParams>) => void;
  resetRule1Globals: () => void;
  setRule1StockOverride: (
    symbol: string,
    patch: Partial<Pick<LeftSideRule1Item, 'normalizedEps' | 'cagr5Y' | 'fairPe'>>
  ) => void;
  clearRule1StockOverride: (symbol: string) => void;

  setCapitalConfig: (totalCapitalTwd: number, usdTwdRate: number) => void;
  upsertHolding: (holding: HoldingRecord) => void;
  removeHolding: (symbol: string) => void;
  replaceHoldings: (
    holdings: HoldingRecord[],
    totalCapitalTwd?: number,
    usdTwdRate?: number
  ) => void;

  setSyncConfig: (patch: {
    gasUrl?: string;
    gasToken?: string;
    workerUrl?: string;
    browserNotifyEnabled?: boolean;
    geminiApiKey?: string;
    geminiModel?: string;
  }) => void;

  hydrateFromDurableStorage: () => Promise<void>;
  flushDurablePrefs: () => Promise<StorageHealth>;
  exportConfigCode: () => string;
  importConfigCode: (code: string) => Promise<void>;
}

function getInitialDeepLinkSymbol(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const sym = params.get('symbol')?.trim().toUpperCase();
  return sym || null;
}

function extractPersistedPrefs(state: WarRoomState): PersistedPrefs {
  return {
    theme: state.theme,
    colorConvention: state.colorConvention,
    rule1GlobalsOverride: state.rule1GlobalsOverride,
    rule1StockOverrides: state.rule1StockOverrides,
    totalCapitalTwd: state.totalCapitalTwd,
    usdTwdRate: state.usdTwdRate,
    holdings: state.holdings,
    gasUrl: state.gasUrl,
    gasToken: state.gasToken,
    workerUrl: state.workerUrl,
    browserNotifyEnabled: state.browserNotifyEnabled,
    geminiApiKey: state.geminiApiKey,
    geminiModel: normalizeGeminiModel(state.geminiModel),
    updatedAt: Date.now(),
  };
}

function normalizeSnapshot(snap: WarRoomSnapshot): WarRoomSnapshot {
  return {
    ...snap,
    bottleneckItems:
      snap.bottleneckItems && snap.bottleneckItems.length > 0
        ? snap.bottleneckItems
        : INITIAL_SNAPSHOT.bottleneckItems,
    bottleneckThemes:
      snap.bottleneckThemes && snap.bottleneckThemes.length > 0
        ? snap.bottleneckThemes
        : INITIAL_SNAPSHOT.bottleneckThemes,
    bottleneckRules:
      snap.bottleneckRules && snap.bottleneckRules.length > 0
        ? snap.bottleneckRules
        : INITIAL_SNAPSHOT.bottleneckRules,
  };
}

const syncBoot = loadPrefsSync();
const bootPrefs = syncBoot.prefs ?? {};
const bootSnapshot = normalizeSnapshot(syncBoot.snapshot ?? INITIAL_SNAPSHOT);

export const useWarRoomStore = create<WarRoomState>()((set, get) => {
  const persistCurrent = () => {
    const prefs = extractPersistedPrefs(get());
    void savePrefsDurable(prefs).then((res) => {
      set((s) => ({
        storageHealth: {
          ...s.storageHealth,
          localStorageOk: res.localStorageOk,
          idbOk: res.idbOk,
          cacheOk: res.cacheOk,
        },
      }));
    });
  };

  return {
    activeTab: 'mission',
    selectedSymbol: getInitialDeepLinkSymbol(),
    theme: bootPrefs.theme ?? 'light',
    colorConvention: bootPrefs.colorConvention ?? 'market',

    snapshot: bootSnapshot,
    quotes: {},
    quotesUpdatedAt: null,
    isFetchingQuotes: false,
    industryRadar: [],
    industryRadarUpdatedAt: null,
    isLoadingIndustryRadar: false,

    rule1GlobalsOverride: bootPrefs.rule1GlobalsOverride ?? { ...bootSnapshot.rule1Globals },
    rule1StockOverrides: bootPrefs.rule1StockOverrides ?? {},

    totalCapitalTwd: bootPrefs.totalCapitalTwd ?? 3_000_000,
    usdTwdRate: bootPrefs.usdTwdRate ?? 32.5,
    holdings: bootPrefs.holdings ?? [],

    gasUrl: bootPrefs.gasUrl ?? '',
    gasToken: bootPrefs.gasToken ?? '',
    workerUrl: bootPrefs.workerUrl ?? '',
    browserNotifyEnabled: bootPrefs.browserNotifyEnabled ?? false,
    geminiApiKey: bootPrefs.geminiApiKey ?? '',
    geminiModel: normalizeGeminiModel(bootPrefs.geminiModel ?? DEFAULT_GEMINI_MODEL),

    storageHealth: {
      localStorageOk: syncBoot.localStorageOk,
      idbOk: false,
      cacheOk: false,
      restoredFromBackup: false,
    },

    setActiveTab: (activeTab) => set({ activeTab }),
    setSelectedSymbol: (selectedSymbol) => set({ selectedSymbol }),
    setTheme: (theme) => {
      set({ theme });
      persistCurrent();
    },
    setColorConvention: (colorConvention) => {
      set({ colorConvention });
      persistCurrent();
    },

    setSnapshot: (rawSnapshot) => {
      const snapshot = normalizeSnapshot(rawSnapshot);
      set({
        snapshot,
        rule1GlobalsOverride: { ...snapshot.rule1Globals },
      });
      saveSnapshotCache(snapshot);
      persistCurrent();
    },
    resetSnapshotToBuiltin: () => {
      set({
        snapshot: INITIAL_SNAPSHOT,
        rule1GlobalsOverride: { ...INITIAL_SNAPSHOT.rule1Globals },
        rule1StockOverrides: {},
      });
      saveSnapshotCache(INITIAL_SNAPSHOT);
      persistCurrent();
    },
    setQuotes: (quotes) =>
      set((state) => ({
        quotes: { ...state.quotes, ...quotes },
        quotesUpdatedAt: new Date().toISOString(),
      })),
    setIsFetchingQuotes: (isFetchingQuotes) => set({ isFetchingQuotes }),
    setIndustryRadar: (industryRadar, updatedAt) =>
      set({
        industryRadar,
        industryRadarUpdatedAt: updatedAt ?? new Date().toISOString(),
      }),
    setIsLoadingIndustryRadar: (isLoadingIndustryRadar) => set({ isLoadingIndustryRadar }),

    setRule1Globals: (patch) => {
      set((state) => ({
        rule1GlobalsOverride: { ...state.rule1GlobalsOverride, ...patch },
      }));
      persistCurrent();
    },
    resetRule1Globals: () => {
      set((state) => ({
        rule1GlobalsOverride: { ...state.snapshot.rule1Globals },
        rule1StockOverrides: {},
      }));
      persistCurrent();
    },
    setRule1StockOverride: (symbol, patch) => {
      set((state) => ({
        rule1StockOverrides: {
          ...state.rule1StockOverrides,
          [symbol]: { ...state.rule1StockOverrides[symbol], ...patch },
        },
      }));
      persistCurrent();
    },
    clearRule1StockOverride: (symbol) => {
      set((state) => {
        const next = { ...state.rule1StockOverrides };
        delete next[symbol];
        return { rule1StockOverrides: next };
      });
      persistCurrent();
    },

    setCapitalConfig: (totalCapitalTwd, usdTwdRate) => {
      set({ totalCapitalTwd, usdTwdRate });
      persistCurrent();
    },

    upsertHolding: (holding) => {
      set((state) => {
        const idx = state.holdings.findIndex((h) => h.symbol === holding.symbol);
        if (idx >= 0) {
          const next = [...state.holdings];
          next[idx] = holding;
          return { holdings: next };
        }
        return { holdings: [...state.holdings, holding] };
      });
      persistCurrent();
    },

    removeHolding: (symbol) => {
      set((state) => ({
        holdings: state.holdings.filter((h) => h.symbol !== symbol),
      }));
      persistCurrent();
    },

    replaceHoldings: (holdings, totalCapitalTwd, usdTwdRate) => {
      set((state) => ({
        holdings,
        totalCapitalTwd: totalCapitalTwd ?? state.totalCapitalTwd,
        usdTwdRate: usdTwdRate ?? state.usdTwdRate,
      }));
      persistCurrent();
    },

    setSyncConfig: (patch) => {
      set((state) => ({
        ...state,
        ...patch,
        geminiModel:
          patch.geminiModel !== undefined
            ? normalizeGeminiModel(patch.geminiModel)
            : state.geminiModel,
      }));
      persistCurrent();
    },

    hydrateFromDurableStorage: async () => {
      await requestPersistentStorage();
      const { bestBackup, idbOk, cacheOk } = await loadPrefsAsyncFallback();
      const curr = get();
      const localHasKeys = Boolean(curr.gasUrl || curr.gasToken || curr.geminiApiKey);

      if (bestBackup && !localHasKeys) {
        set({
          theme: bestBackup.theme ?? curr.theme,
          colorConvention: bestBackup.colorConvention ?? curr.colorConvention,
          rule1GlobalsOverride: bestBackup.rule1GlobalsOverride ?? curr.rule1GlobalsOverride,
          rule1StockOverrides: bestBackup.rule1StockOverrides ?? curr.rule1StockOverrides,
          totalCapitalTwd: bestBackup.totalCapitalTwd ?? curr.totalCapitalTwd,
          usdTwdRate: bestBackup.usdTwdRate ?? curr.usdTwdRate,
          holdings: bestBackup.holdings ?? curr.holdings,
          gasUrl: bestBackup.gasUrl ?? curr.gasUrl,
          gasToken: bestBackup.gasToken ?? curr.gasToken,
          workerUrl: bestBackup.workerUrl ?? curr.workerUrl,
          browserNotifyEnabled: bestBackup.browserNotifyEnabled ?? curr.browserNotifyEnabled,
          geminiApiKey: bestBackup.geminiApiKey ?? curr.geminiApiKey,
          geminiModel: normalizeGeminiModel(bestBackup.geminiModel ?? curr.geminiModel),
          storageHealth: {
            localStorageOk: curr.storageHealth.localStorageOk,
            idbOk,
            cacheOk,
            restoredFromBackup: true,
          },
        });
        // Re-mirror recovered keys back into localStorage
        await savePrefsDurable(extractPersistedPrefs(get()));
      } else {
        // Ensure current prefs are mirrored into IDB + CacheStorage
        const res = await savePrefsDurable(extractPersistedPrefs(curr));
        set({
          storageHealth: {
            localStorageOk: res.localStorageOk,
            idbOk: res.idbOk || idbOk,
            cacheOk: res.cacheOk || cacheOk,
            restoredFromBackup: false,
          },
        });
      }
    },

    flushDurablePrefs: async () => {
      const res = await savePrefsDurable(extractPersistedPrefs(get()));
      const health: StorageHealth = {
        localStorageOk: res.localStorageOk,
        idbOk: res.idbOk,
        cacheOk: res.cacheOk,
        restoredFromBackup: get().storageHealth.restoredFromBackup,
      };
      set({ storageHealth: health });
      return health;
    },

    exportConfigCode: () => {
      const s = get();
      return encodeConfigBundle({
        v: 1,
        gasUrl: s.gasUrl,
        gasToken: s.gasToken,
        workerUrl: s.workerUrl,
        geminiApiKey: s.geminiApiKey,
        geminiModel: s.geminiModel,
      });
    },

    importConfigCode: async (code: string) => {
      const bundle = decodeConfigBundle(code);
      set((s) => ({
        gasUrl: bundle.gasUrl ?? s.gasUrl,
        gasToken: bundle.gasToken ?? s.gasToken,
        workerUrl: bundle.workerUrl ?? s.workerUrl,
        geminiApiKey: bundle.geminiApiKey ?? s.geminiApiKey,
        geminiModel: normalizeGeminiModel(bundle.geminiModel ?? s.geminiModel),
      }));
      await get().flushDurablePrefs();
    },
  };
});
