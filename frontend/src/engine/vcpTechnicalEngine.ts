import type {
  BollingerPoint,
  CandlePoint,
  EmaPoint,
  MarketType,
  PositionSizeResult,
  VcpTechnicalAnalysis,
} from '../types/warRoom';

export function calcSmaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function calcEmaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  let ema = seed / period;
  out[period - 1] = ema;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function calcRsi14(closes: number[]): number | null {
  const period = 14;
  if (closes.length <= period) return null;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
  }

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function calcBollingerSeries(
  candles: CandlePoint[],
  period = 20,
  mult = 2.0
): BollingerPoint[] {
  const closes = candles.map((c) => c.close);
  const sma = calcSmaSeries(closes, period);
  const result: BollingerPoint[] = [];

  for (let i = 0; i < candles.length; i++) {
    const mid = sma[i];
    if (mid === null) continue;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = closes[j] - mid;
      variance += diff * diff;
    }
    const std = Math.sqrt(variance / period);
    const upper = mid + mult * std;
    const lower = mid - mult * std;
    const width = mid > 0 ? (upper - lower) / mid : 0;
    result.push({
      time: candles[i].time,
      mid,
      upper,
      lower,
      width,
    });
  }
  return result;
}

/**
 * Full VCP × Bollinger Squeeze/Expansion × Fibonacci Pro technical analyzer
 * Aligns with vcp_bb_fib_pro.pine & my_stock_terminal_vcp_module.js.
 */
export function analyzeVcpBollingerFib(
  rawCandles: CandlePoint[],
  options?: {
    sheetPivot?: number;
    sheetStop?: number;
    sqzLook?: number;
    sqzTol?: number;
  }
): VcpTechnicalAnalysis | null {
  if (rawCandles.length < 22) return null;

  const candles = [...rawCandles].sort((a, b) => a.time.localeCompare(b.time));
  const n = candles.length;
  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume ?? 0);

  const sma50Arr = calcSmaSeries(closes, 50);
  const sma200Arr = calcSmaSeries(closes, 200);
  const vol50Arr = calcSmaSeries(volumes, 50);
  const ema5Arr = calcEmaSeries(closes, 5);
  const ema10Arr = calcEmaSeries(closes, 10);
  const ema20Arr = calcEmaSeries(closes, 20);
  const rsi14 = calcRsi14(closes);

  const bbSeries = calcBollingerSeries(candles, 20, 2.0);
  const bbByTime = new Map<string, BollingerPoint>();
  for (const b of bbSeries) bbByTime.set(b.time, b);

  const ema10Series: EmaPoint[] = [];
  const ema20Series: EmaPoint[] = [];
  for (let i = 0; i < n; i++) {
    if (ema10Arr[i] !== null) ema10Series.push({ time: candles[i].time, value: ema10Arr[i]! });
    if (ema20Arr[i] !== null) ema20Series.push({ time: candles[i].time, value: ema20Arr[i]! });
  }

  const sqzLook = options?.sqzLook ?? 60;
  const sqzTol = options?.sqzTol ?? 1.25;

  const squeezeFlags: boolean[] = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const bb = bbByTime.get(candles[i].time);
    if (!bb) continue;
    const start = Math.max(0, i - sqzLook + 1);
    let minW = Infinity;
    for (let j = start; j <= i; j++) {
      const b2 = bbByTime.get(candles[j].time);
      if (b2 && b2.width < minW) minW = b2.width;
    }
    if (minW < Infinity) {
      squeezeFlags[i] = bb.width <= minW * sqzTol;
    }
  }

  const lastIdx = n - 1;
  const last = candles[lastIdx];
  const prev = candles[lastIdx - 1];
  const lastBb = bbByTime.get(last.time) ?? null;
  const prevBb = bbByTime.get(prev.time) ?? null;

  const isSqueeze = squeezeFlags[lastIdx];
  let wasSqzWithin5 = false;
  for (let i = Math.max(0, lastIdx - 5); i <= lastIdx; i++) {
    if (squeezeFlags[i]) {
      wasSqzWithin5 = true;
      break;
    }
  }

  const bbExpUp = Boolean(
    lastBb && prevBb && last.close > lastBb.upper && lastBb.upper > prevBb.upper
  );

  // 20-day pivot high (excluding current bar) & 10-day VCP contraction low (excluding current bar)
  let pivotHigh20: number | null = null;
  if (lastIdx >= 20) {
    let maxH = -Infinity;
    for (let i = lastIdx - 20; i < lastIdx; i++) {
      if (candles[i].high > maxH) maxH = candles[i].high;
    }
    pivotHigh20 = maxH > -Infinity ? maxH : null;
  }

  let vcpLastLow10: number | null = null;
  if (lastIdx >= 10) {
    let minL = Infinity;
    for (let i = lastIdx - 10; i < lastIdx; i++) {
      if (candles[i].low < minL) minL = candles[i].low;
    }
    vcpLastLow10 = minL < Infinity ? minL : null;
  }

  const sma50 = sma50Arr[lastIdx];
  const sma200 = sma200Arr[lastIdx];
  const ema5 = ema5Arr[lastIdx];
  const ema10 = ema10Arr[lastIdx];
  const ema20 = ema20Arr[lastIdx];
  const vol50 = vol50Arr[lastIdx];

  const volRatio = vol50 && vol50 > 0 ? (last.volume ?? 0) / vol50 : null;
  const volSurge = volRatio !== null && volRatio >= 1.5;

  const barRange = Math.max(last.high - last.low, 0.0001);
  const closePos = (last.close - last.low) / barRange;
  const strongClose = closePos >= 0.5;

  const trendOK = Boolean(
    sma50 !== null && sma200 !== null && last.close > sma50 && last.close > sma200 && sma50 > sma200
  );

  const breakoutSig = Boolean(
    trendOK &&
      wasSqzWithin5 &&
      pivotHigh20 !== null &&
      last.close > pivotHigh20 &&
      volSurge &&
      bbExpUp &&
      strongClose
  );

  const squatSig = Boolean(
    pivotHigh20 !== null && last.high > pivotHigh20 && volSurge && closePos < 0.5
  );

  // 3-Day follow-through failure: within 1..3 bars after a volume-backed pivot breakout, close < breakout midpoint on >50D avg vol
  let fail3Day = false;
  for (let offset = 1; offset <= 3; offset++) {
    const boIdx = lastIdx - offset;
    if (boIdx < 20) continue;
    let boPivot = -Infinity;
    for (let j = boIdx - 20; j < boIdx; j++) {
      if (candles[j].high > boPivot) boPivot = candles[j].high;
    }
    const boBar = candles[boIdx];
    const boVol50 = vol50Arr[boIdx];
    const boVolSurge = boVol50 && boVol50 > 0 ? (boBar.volume ?? 0) >= boVol50 * 1.5 : false;
    if (boBar.close > boPivot && boVolSurge) {
      const boMid = (boBar.open + boBar.close) / 2;
      if (last.close < boMid && vol50 && (last.volume ?? 0) > vol50) {
        fail3Day = true;
      }
      break;
    }
  }

  // 20-day ADR%
  let adrSum = 0;
  let adrCount = 0;
  for (let i = Math.max(0, n - 20); i < n; i++) {
    if (candles[i].low > 0) {
      adrSum += ((candles[i].high - candles[i].low) / candles[i].low) * 100;
      adrCount++;
    }
  }
  const adrPct20 = adrCount > 0 ? adrSum / adrCount : null;

  // Fibonacci fixed anchors: 0% = vcpLastLow10, 100% = sheetPivot ?? pivotHigh20
  const activeLow = vcpLastLow10;
  const activePivot = options?.sheetPivot ?? pivotHigh20;
  let fib1272: number | null = null;
  let fib1618: number | null = null;
  let fib2618: number | null = null;
  let retrace382: number | null = null;
  let retrace618: number | null = null;

  if (activeLow !== null && activePivot !== null && activePivot > activeLow) {
    const span = activePivot - activeLow;
    fib1272 = activeLow + span * 1.272;
    fib1618 = activeLow + span * 1.618;
    fib2618 = activeLow + span * 2.618;

    let recentHigh = activePivot;
    for (let i = Math.max(0, n - 10); i < n; i++) {
      if (candles[i].high > recentHigh) recentHigh = candles[i].high;
    }
    const retSpan = recentHigh - activeLow;
    retrace382 = recentHigh - retSpan * 0.382;
    retrace618 = recentHigh - retSpan * 0.618;
  }

  // Left-side 4M oversold technical radar
  const distToMa50Pct = sma50 && sma50 > 0 ? ((last.close - sma50) / sma50) * 100 : null;
  const belowMa200 = Boolean(sma200 !== null && last.close < sma200);
  const reclaimedShortEma = Boolean(
    (ema5 !== null && last.close >= ema5) || (ema10 !== null && last.close >= ema10)
  );
  const vdu = volRatio !== null && volRatio < 0.8;

  let leftRadarStage: VcpTechnicalAnalysis['leftRadarStage'] = 'NEUTRAL';
  const isDeeplyOversold = Boolean(
    (rsi14 !== null && rsi14 <= 35) || (distToMa50Pct !== null && distToMa50Pct <= -10) || belowMa200
  );
  if (isDeeplyOversold) {
    leftRadarStage = reclaimedShortEma ? 'TRANCHE_1_READY' : 'WATCHLIST_FALLING';
  }

  let bbWidthMinPct: number | null = null;
  if (lastBb) {
    const start = Math.max(0, lastIdx - sqzLook + 1);
    let minW = Infinity;
    for (let j = start; j <= lastIdx; j++) {
      const b2 = bbByTime.get(candles[j].time);
      if (b2 && b2.width < minW) minW = b2.width;
    }
    if (minW < Infinity) bbWidthMinPct = minW * 100;
  }

  return {
    latestClose: last.close,
    sma50,
    sma200,
    ema5,
    ema10,
    ema20,
    rsi14,
    bbSeries,
    ema10Series,
    ema20Series,
    bbWidthPct: lastBb ? lastBb.width * 100 : null,
    bbWidthMinPct,
    isSqueeze,
    wasSqzWithin5,
    bbExpUp,
    trendOK,
    pivotHigh20,
    vcpLastLow10,
    volRatio,
    volSurge,
    closePos,
    strongClose,
    breakoutSig,
    squatSig,
    fail3Day,
    adrPct20,
    fib1272,
    fib1618,
    fib2618,
    retrace382,
    retrace618,
    distToMa50Pct,
    belowMa200,
    reclaimedShortEma,
    vdu,
    leftRadarStage,
  };
}

/**
 * Fixed-risk position sizing calculator:
 * Shares = floor((TotalCapital * riskPct%) / (entryPrice - stopPrice))
 */
export function calculatePositionSize(params: {
  totalCapitalTwd: number;
  usdTwdRate: number;
  market: MarketType;
  riskPct: number;
  entryPrice: number;
  stopPrice: number;
  currentExposurePct: number;
  regimeCapMax: number;
}): PositionSizeResult {
  const {
    totalCapitalTwd,
    usdTwdRate,
    market,
    riskPct,
    entryPrice,
    stopPrice,
    currentExposurePct,
    regimeCapMax,
  } = params;

  const riskAmountTwd = Math.max(0, totalCapitalTwd * (riskPct / 100));
  const riskPerShareOriginal = entryPrice - stopPrice;

  if (riskPerShareOriginal <= 0 || entryPrice <= 0 || totalCapitalTwd <= 0) {
    return {
      shares: 0,
      lotsTw: 0,
      riskAmountTwd,
      positionValueTwd: 0,
      positionWeightPct: 0,
      projectedTotalExposurePct: currentExposurePct,
      exceedsRegimeCap: currentExposurePct > regimeCapMax,
    };
  }

  const fx = market === 'US' ? usdTwdRate : 1;
  const riskPerShareTwd = riskPerShareOriginal * fx;
  const shares = Math.floor(riskAmountTwd / riskPerShareTwd);
  const lotsTw = market === 'TW' ? Math.floor(shares / 1000) : 0;
  const positionValueTwd = shares * entryPrice * fx;
  const positionWeightPct = (positionValueTwd / totalCapitalTwd) * 100;
  const projectedTotalExposurePct = currentExposurePct + positionWeightPct;

  return {
    shares,
    lotsTw,
    riskAmountTwd,
    positionValueTwd,
    positionWeightPct,
    projectedTotalExposurePct,
    exceedsRegimeCap: projectedTotalExposurePct > regimeCapMax,
  };
}
