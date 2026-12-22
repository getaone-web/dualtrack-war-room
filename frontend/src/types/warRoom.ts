export type MarketType = 'US' | 'TW';
export type MarketLight = 'RED' | 'YELLOW' | 'GREEN';
export type ColorConvention = 'market' | 'tw' | 'us';
export type ThemeMode = 'light' | 'dark';

export type TabKey =
  | 'mission'
  | 'right'
  | 'left'
  | 'bottleneck'
  | 'portfolio'
  | 'settings';

export interface MarketRegime {
  date: string;
  light: MarketLight;
  lightLabel: string;
  exposureCapMin: number;
  exposureCapMax: number;
  exposureCapText: string;
  usWeeklySummary: string;
  twWeeklySummary: string;
  twMarginBalanceBillion: number;
  twMarginDeltaText: string;
  twMarginRatioPct: number;
  twMarginRatioNote: string;
  etfFlowNote: string;
  leftOversoldStatus: string;
  weeklyStrategyNote: string;
}

export type PoolStatusCategory =
  | 'qualified'
  | 'strong_candidate'
  | 'watch_candidate'
  | 'watching'
  | 'failed';

export interface RightSidePoolItem {
  market: MarketType;
  symbol: string;
  name: string;
  sector: string;
  statusCategory: PoolStatusCategory;
  statusLabel: string;
  statusNote: string;
  snapshotPrice?: number;
}

export interface RightSideAlertItem {
  symbol: string;
  market: MarketType;
  name: string;
  tier?: string;
  sector?: string;
  snapshotPrice: number;
  pattern: string;
  pivotPrice: number;
  secondaryPivotPrice?: number;
  maxChasePrice: number;
  stopLossPrice: number;
  trailingEma20: number;
  ma50?: number;
  ma200?: number;
  weeksSelected?: number;
  rsSummary?: string;
  earningsCleared: boolean;
  hasWarning: boolean;
  warningReason?: string;
  notes: string;
  googleFinanceUrl?: string;
  vcpFeatures?: string;
  maTrendText?: string;
  eventNote?: string;
  bollingerNote?: string;
  trackType?: 'A' | 'B';
}

export interface VcpFourWeekEntry {
  market: MarketType;
  tier: string;
  symbol: string;
  name: string;
  sector: string;
  weeksLabel: string;
  latestStatus: string;
  w3: string;
  w2: string;
  w1: string;
  current: string;
  summary: string;
  pivotStopText: string;
}

export interface Rule1GlobalParams {
  baseDate: string;
  years: number;
  marr: number;
  mosDiscount: number;
  aiDiscount: number;
}

export interface LeftSideRule1Item {
  symbol: string;
  market: MarketType;
  name: string;
  tierCategory: 'A' | 'B' | 'C';
  tierLabel: string;
  rating4M: string;
  moatSummary: string;
  snapshotPrice: number;
  normalizedEps: number;
  cagr5Y: number;
  fairPe: number;
  aiRangeText: string;
  sheetStatusLabel: string;
  isRedFlag: boolean;
  redFlagReason?: string;
  diagnosisNote: string;
}

export type ValuationZone =
  | 'RED_FLAG'
  | 'MOS_50'
  | 'AI_70'
  | 'BELOW_STICKER'
  | 'NEAR_FAIR'
  | 'OVERVALUED';

export interface Rule1ComputedValuation {
  epsUsed: number;
  cagrUsed: number;
  fairPeUsed: number;
  futureEps: number;
  futureTarget: number;
  stickerPrice: number;
  mosPrice: number;
  aiBuyPrice: number;
  pctToSticker: number;
  pctToAiBuy: number;
  pctToMos: number;
  zone: ValuationZone;
}

export interface TrancheEntry {
  id: string;
  batch: 1 | 2 | 3;
  targetWeightPct: 30 | 30 | 40;
  shares: number;
  price: number;
  date: string;
  note?: string;
}

export interface HoldingRecord {
  symbol: string;
  market: MarketType;
  name: string;
  track: 'left_334' | 'right_swing';
  targetBudgetCurrency: 'USD' | 'TWD';
  targetBudgetAmount: number;
  tranches: TrancheEntry[];
  rightShares?: number;
  rightAvgCost?: number;
  rightStopOverride?: number;
  updatedAt: string;
}

export interface LiveQuote {
  symbol: string;
  price: number;
  prevClose?: number;
  change?: number;
  changePct?: number;
  extendedPrice?: number;
  extendedChangePct?: number;
  updatedAt: string;
  source: 'finmind' | 'cnbc' | 'gas' | 'worker' | 'snapshot';
}

export type ActionBucket =
  | 'P0_URGENT'
  | 'P1_LEFT_BUY'
  | 'P2_RIGHT_BREAKOUT'
  | 'P3_WATCH'
  | 'P4_BLOCKED';

export interface UnifiedStockSignal {
  symbol: string;
  market: MarketType;
  name: string;
  sector: string;
  livePrice: number;
  quoteSource: LiveQuote['source'];
  changePct?: number;
  extendedPrice?: number;
  extendedChangePct?: number;
  isDualTrack: boolean;
  trackType?: 'A' | 'B';
  rightPool?: RightSidePoolItem;
  rightAlert?: RightSideAlertItem;
  vcp4w?: VcpFourWeekEntry;
  leftRule1?: LeftSideRule1Item;
  bottleneck?: BottleneckWatchItem;
  valuation?: Rule1ComputedValuation;
  holding?: HoldingRecord;
  holdingShares: number;
  holdingAvgCost: number | null;
  holdingUnrealizedPct: number | null;
  bucket: ActionBucket;
  priorityScore: number;
  headlineAction: string;
  reasons: string[];
  guardrails: string[];
  redLightCapWarning: boolean;
  isHeldAlert: boolean;
  distToPivotPct?: number;
  distToStopPct?: number;
  isOverExtended?: boolean;
}

export interface PortfolioExposureSummary {
  totalCapitalTwd: number;
  usdTwdRate: number;
  totalMarketValueTwd: number;
  rightExposureTwd: number;
  leftExposureTwd: number;
  totalExposurePct: number;
  rightExposurePct: number;
  leftExposurePct: number;
  regimeCapMin: number;
  regimeCapMax: number;
  remainingToCapPct: number;
  isOverExposed: boolean;
}

export type BottleneckPoolType = 'ACTIVE' | 'SEED' | 'WATCH';
export type BottleneckEtfTag = 'GRID' | 'ITA' | 'PAVE' | 'OTHER';
export type IndustrySignalStatus = 'LEADING' | 'SQUEEZE' | 'NEUTRAL' | 'WEAK';

export interface BottleneckSubScores {
  orderVisibility: number;
  pricingPower: number;
  switchingCost: number;
  capitalDiscipline: number;
}

export interface BottleneckWatchItem {
  symbol: string;
  name: string;
  market: MarketType;
  catalystTag: string;
  sourceEtf: BottleneckEtfTag;
  pool: BottleneckPoolType;
  revenueYoYText: string;
  scores: BottleneckSubScores;
  bottleneckScore: number; // 0-8
  seedAddedDate: string; // YYYY-MM-DD
  daysInSeed: number;
  status90dLabel: string;
  isExpired90d: boolean;
  isApproaching90d: boolean;
  isEventWhitelist: boolean;
  sheetRsText?: string;
  sheetBbwPctText?: string;
  sheetVolRatioText?: string;
  sheetTechState?: string;
  sheetRrText?: string;
  notes: string;
}

export interface BottleneckTheme2027 {
  id: number;
  name: string;
  bottleneckNodes: string;
  keyIndicators: string;
  catalystTag: string;
  relatedEtf?: BottleneckEtfTag;
  twSupplyChainHint: string;
}

export interface BottleneckPoolRule {
  poolName: string;
  criteria: string;
  singleStockCap: string;
  totalAllocation: string;
  entryRule: string;
  stopAndExitRule: string;
}

export interface IndustryEtfBenchmarkConfig {
  symbol: 'GRID' | 'ITA' | 'PAVE';
  name: string;
  trackLabel: string;
  focusSummary: string;
  coreHoldings: string[];
  twMappingHint: string;
}

export interface IndustryEtfRadarItem {
  symbol: 'GRID' | 'ITA' | 'PAVE';
  name: string;
  trackLabel: string;
  price: number;
  changePct?: number;
  ret20Pct: number | null;
  ret60Pct: number | null;
  rs20VsSpy: number | null;
  rs60VsSpy: number | null;
  emaTrendOk: boolean;
  aboveEma50: boolean;
  bbwPct: number | null;
  squeezeActive: boolean;
  volRatio20: number | null;
  pineBreakoutCond: boolean;
  vcpMonitorState: VcpMonitorState;
  status: IndustrySignalStatus;
  statusLabel: string;
  actionHint: string;
  twMappingHint: string;
  coreHoldings: string[];
  updatedAt: string;
}

export interface WarRoomSnapshot {
  syncedAt: string;
  source: 'builtin' | 'gas';
  marketRegimeHistory: MarketRegime[];
  rightPool: RightSidePoolItem[];
  rightAlerts: RightSideAlertItem[];
  vcpFourWeek: VcpFourWeekEntry[];
  rule1Globals: Rule1GlobalParams;
  leftRule1: LeftSideRule1Item[];
  bottleneckItems?: BottleneckWatchItem[];
  bottleneckThemes?: BottleneckTheme2027[];
  bottleneckRules?: BottleneckPoolRule[];
}

export interface CandlePoint {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface BollingerPoint {
  time: string;
  mid: number;
  upper: number;
  lower: number;
  width: number;
}

export interface EmaPoint {
  time: string;
  value: number;
}

export interface LockedFibBreakout {
  barIndex: number;
  time: string;
  entry: number;
  stop: number;
  swingLow: number;
  swingHigh: number;
  fib1272: number;
  fib1618: number;
  fib2000: number;
}

export type VcpMonitorState =
  | 'BREAKOUT'
  | 'SQUEEZE_READY'
  | 'BULL_CONSOLIDATING'
  | 'TREND_NOT_READY';

export interface BreakoutMarker {
  time: string;
  price: number;
}

export interface VcpTechnicalAnalysis {
  latestClose: number;
  sma50: number | null;
  sma200: number | null;
  ema5: number | null;
  ema10: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi14: number | null;
  bbSeries: BollingerPoint[];
  ema10Series: EmaPoint[];
  ema20Series: EmaPoint[];
  ema50Series: EmaPoint[];
  ema200Series: EmaPoint[];
  bbWidthPct: number | null;
  bbWidthMinPct: number | null;
  isSqueeze: boolean;
  wasSqzWithin5: boolean;
  bbExpUp: boolean;
  trendOK: boolean;
  pivotHigh20: number | null;
  vcpLastLow10: number | null;
  volRatio: number | null;
  volSurge: boolean;
  closePos: number | null;
  strongClose: boolean;
  breakoutSig: boolean;
  squatSig: boolean;
  fail3Day: boolean;
  adrPct20: number | null;
  fib1272: number | null;
  fib1618: number | null;
  fib2618: number | null;
  retrace382: number | null;
  retrace618: number | null;
  distToMa50Pct: number | null;
  belowMa200: boolean;
  reclaimedShortEma: boolean;
  vdu: boolean;
  leftRadarStage: 'TRANCHE_1_READY' | 'WATCHLIST_FALLING' | 'NEUTRAL';
  // Pine Script v6 (VCP BBW Squeeze Breakout + Locked Fib)
  bbwPct: number | null;
  bbwNewLow: boolean;
  squeezeActive: boolean;
  squeezeTimes: string[];
  emaTrendOk: boolean;
  hasEnoughForEma200: boolean;
  volRatio20: number | null;
  volOk20: boolean;
  pineBreakoutCond: boolean;
  vcpMonitorState: VcpMonitorState;
  lockedBreakout: LockedFibBreakout | null;
  barsSinceLastBreakout: number | null;
  rr1272: number | null;
  rr1618: number | null;
  rr2000: number | null;
  breakoutMarkers: BreakoutMarker[];
}

export interface PositionSizeResult {
  shares: number;
  lotsTw: number;
  riskAmountTwd: number;
  positionValueTwd: number;
  positionWeightPct: number;
  projectedTotalExposurePct: number;
  exceedsRegimeCap: boolean;
}
