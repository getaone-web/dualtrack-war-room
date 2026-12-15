import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { INITIAL_SNAPSHOT } from '../data/initialSnapshot';
import type {
  ColorConvention,
  HoldingRecord,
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

  setActiveTab: (tab: TabKey) => void;
  setSelectedSymbol: (symbol: string | null) => void;
  setTheme: (theme: ThemeMode) => void;
  setColorConvention: (conv: ColorConvention) => void;

  setSnapshot: (snapshot: WarRoomSnapshot) => void;
  resetSnapshotToBuiltin: () => void;
  setQuotes: (quotes: Record<string, LiveQuote>) => void;
  setIsFetchingQuotes: (loading: boolean) => void;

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
  replaceHoldings: (holdings: HoldingRecord[], totalCapitalTwd?: number, usdTwdRate?: number) => void;

  setSyncConfig: (patch: {
    gasUrl?: string;
    gasToken?: string;
    workerUrl?: string;
    browserNotifyEnabled?: boolean;
    geminiApiKey?: string;
    geminiModel?: string;
  }) => void;
}

function getInitialDeepLinkSymbol(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const sym = params.get('symbol')?.trim().toUpperCase();
  return sym || null;
}

export const useWarRoomStore = create<WarRoomState>()(
  persist(
    (set) => ({
      activeTab: 'mission',
      selectedSymbol: getInitialDeepLinkSymbol(),
      theme: 'light',
      colorConvention: 'market',

      snapshot: INITIAL_SNAPSHOT,
      quotes: {},
      quotesUpdatedAt: null,
      isFetchingQuotes: false,

      rule1GlobalsOverride: { ...INITIAL_SNAPSHOT.rule1Globals },
      rule1StockOverrides: {},

      totalCapitalTwd: 3_000_000,
      usdTwdRate: 32.5,
      holdings: [],

      gasUrl: '',
      gasToken: '',
      workerUrl: '',
      browserNotifyEnabled: false,
      geminiApiKey: '',
      geminiModel: 'gemini-2.5-flash',

      setActiveTab: (activeTab) => set({ activeTab }),
      setSelectedSymbol: (selectedSymbol) => set({ selectedSymbol }),
      setTheme: (theme) => set({ theme }),
      setColorConvention: (colorConvention) => set({ colorConvention }),

      setSnapshot: (snapshot) =>
        set({
          snapshot,
          rule1GlobalsOverride: { ...snapshot.rule1Globals },
        }),
      resetSnapshotToBuiltin: () =>
        set({
          snapshot: INITIAL_SNAPSHOT,
          rule1GlobalsOverride: { ...INITIAL_SNAPSHOT.rule1Globals },
          rule1StockOverrides: {},
        }),
      setQuotes: (quotes) =>
        set((state) => ({
          quotes: { ...state.quotes, ...quotes },
          quotesUpdatedAt: new Date().toISOString(),
        })),
      setIsFetchingQuotes: (isFetchingQuotes) => set({ isFetchingQuotes }),

      setRule1Globals: (patch) =>
        set((state) => ({
          rule1GlobalsOverride: { ...state.rule1GlobalsOverride, ...patch },
        })),
      resetRule1Globals: () =>
        set((state) => ({
          rule1GlobalsOverride: { ...state.snapshot.rule1Globals },
          rule1StockOverrides: {},
        })),
      setRule1StockOverride: (symbol, patch) =>
        set((state) => ({
          rule1StockOverrides: {
            ...state.rule1StockOverrides,
            [symbol]: { ...state.rule1StockOverrides[symbol], ...patch },
          },
        })),
      clearRule1StockOverride: (symbol) =>
        set((state) => {
          const next = { ...state.rule1StockOverrides };
          delete next[symbol];
          return { rule1StockOverrides: next };
        }),

      setCapitalConfig: (totalCapitalTwd, usdTwdRate) =>
        set({ totalCapitalTwd, usdTwdRate }),

      upsertHolding: (holding) =>
        set((state) => {
          const idx = state.holdings.findIndex((h) => h.symbol === holding.symbol);
          if (idx >= 0) {
            const next = [...state.holdings];
            next[idx] = holding;
            return { holdings: next };
          }
          return { holdings: [...state.holdings, holding] };
        }),

      removeHolding: (symbol) =>
        set((state) => ({
          holdings: state.holdings.filter((h) => h.symbol !== symbol),
        })),

      replaceHoldings: (holdings, totalCapitalTwd, usdTwdRate) =>
        set((state) => ({
          holdings,
          totalCapitalTwd: totalCapitalTwd ?? state.totalCapitalTwd,
          usdTwdRate: usdTwdRate ?? state.usdTwdRate,
        })),

      setSyncConfig: (patch) => set((state) => ({ ...state, ...patch })),
    }),
    {
      name: 'dualtrack_warroom_v1',
      partialize: (state) => ({
        theme: state.theme,
        colorConvention: state.colorConvention,
        snapshot: state.snapshot,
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
        geminiModel: state.geminiModel,
      }),
    }
  )
);
