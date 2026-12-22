import type {
  BollingerPoint,
  BreakoutMarker,
  CandlePoint,
  EmaPoint,
  LockedFibBreakout,
  MarketType,
  PositionSizeResult,
  VcpMonitorState,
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

function calcRR(
  entry: number | undefined,
  stop: number | undefined,
  target: number | undefined
): number | null {
  if (entry === undefined || stop === undefined || target === undefined) return null;
  const risk = entry - stop;
  const reward = target - entry;
  if (risk <= 0 || reward <= 0) return null;
  return reward / risk;
}

/**
 * Full VCP × Bollinger Squeeze/Expansion × Locked Fibonacci Pro technical analyzer.
 * Faithfully ports the user's Pine Script v6 ("VCP BBW Squeeze Breakout + Locked Fib")
 * while retaining Squat, 3-Day Fail, ADR%, and Left-Side 4M Oversold Radar metrics.
 */
export function analyzeVcpBollingerFib(
  rawCandles: CandlePoint[],
  options?: {
    sheetPivot?: number;
    sheetStop?: number;
    sqzLook?: number;
    sqzTol?: number;
    bbLen?: number;
    bbMult?: number;
    bbwLookback?: number;
    squeezeWin?: number;
    volLen?: number;
    volMult?: number;
    emaFastLen?: number;
    emaMidLen?: number;
    emaSlowLen?: number;
    useEma200?: boolean;
    fibLookback?: number;
  }
): VcpTechnicalAnalysis | null {
  if (rawCandles.length < 22) return null;

  const candles = [...rawCandles].sort((a, b) => a.time.localeCompare(b.time));
  const n = candles.length;
  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume ?? 0);

  const bbLen = options?.bbLen ?? 20;
  const bbMult = options?.bbMult ?? 2.0;
  const bbwLookback = options?.bbwLookback ?? 60;
  const squeezeWin = options?.squeezeWin ?? 10;
  const volLen = options?.volLen ?? 20;
  const volMult = options?.volMult ?? 1.5;
  const emaFastLen = options?.emaFastLen ?? 20;
  const emaMidLen = options?.emaMidLen ?? 50;
  const emaSlowLen = options?.emaSlowLen ?? 200;
  const useEma200 = options?.useEma200 ?? true;
  const fibLookback = options?.fibLookback ?? 50;

  const sma50Arr = calcSmaSeries(closes, 50);
  const sma200Arr = calcSmaSeries(closes, 200);
  const vol20Arr = calcSmaSeries(volumes, volLen);
  const vol50Arr = calcSmaSeries(volumes, 50);
  const ema5Arr = calcEmaSeries(closes, 5);
  const ema10Arr = calcEmaSeries(closes, 10);
  const ema20Arr = calcEmaSeries(closes, emaFastLen);
  const ema50Arr = calcEmaSeries(closes, emaMidLen);
  const ema200Arr = calcEmaSeries(closes, emaSlowLen);
  const rsi14 = calcRsi14(closes);

  const bbSeries = calcBollingerSeries(candles, bbLen, bbMult);
  const bbByIndex: Array<BollingerPoint | null> = new Array(n).fill(null);
  const bbByTime = new Map<string, BollingerPoint>();
  for (const b of bbSeries) bbByTime.set(b.time, b);

  const ema10Series: EmaPoint[] = [];
  const ema20Series: EmaPoint[] = [];
  const ema50Series: EmaPoint[] = [];
  const ema200Series: EmaPoint[] = [];
  for (let i = 0; i < n; i++) {
    bbByIndex[i] = bbByTime.get(candles[i].time) ?? null;
    if (ema10Arr[i] !== null) ema10Series.push({ time: candles[i].time, value: ema10Arr[i]! });
    if (ema20Arr[i] !== null) ema20Series.push({ time: candles[i].time, value: ema20Arr[i]! });
    if (ema50Arr[i] !== null) ema50Series.push({ time: candles[i].time, value: ema50Arr[i]! });
    if (ema200Arr[i] !== null) ema200Series.push({ time: candles[i].time, value: ema200Arr[i]! });
  }

  // Legacy tolerance squeeze (for wasSqzWithin5)
  const sqzLook = options?.sqzLook ?? 60;
  const sqzTol = options?.sqzTol ?? 1.25;
  const squeezeTolFlags: boolean[] = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const bb = bbByIndex[i];
    if (!bb) continue;
    const start = Math.max(0, i - sqzLook + 1);
    let minW = Infinity;
    for (let j = start; j <= i; j++) {
      const b2 = bbByIndex[j];
      if (b2 && b2.width < minW) minW = b2.width;
    }
    if (minW < Infinity) {
      squeezeTolFlags[i] = bb.width <= minW * sqzTol;
    }
  }

  // Pine Script v6 bar-by-bar replay: bbwNewLow, squeezeActive, emaTrendOk, volOk20, breakoutCond, Locked Fib
  const bbwNewLowArr: boolean[] = new Array(n).fill(false);
  const squeezeActiveArr: boolean[] = new Array(n).fill(false);
  const squeezeTimes: string[] = [];
  const breakoutMarkers: BreakoutMarker[] = [];
  let lockedBreakout: LockedFibBreakout | null = null;
  let lastBreakoutCond = false;

  for (let i = 0; i < n; i++) {
    const bb = bbByIndex[i];
    if (bb) {
      const start = Math.max(0, i - bbwLookback);
      let priorMin = Infinity;
      let validPrior = 0;
      for (let j = start; j < i; j++) {
        const bPrev = bbByIndex[j];
        if (bPrev) {
          validPrior++;
          if (bPrev.width < priorMin) priorMin = bPrev.width;
        }
      }
      if (validPrior >= 10 && bb.width <= priorMin) {
        bbwNewLowArr[i] = true;
        squeezeTimes.push(candles[i].time);
      }
    }

    let sqzActive = false;
    for (let j = Math.max(0, i - squeezeWin + 1); j <= i; j++) {
      if (bbwNewLowArr[j]) {
        sqzActive = true;
        break;
      }
    }
    squeezeActiveArr[i] = sqzActive;

    const eFast = ema20Arr[i];
    const eMid = ema50Arr[i];
    const eSlow = ema200Arr[i];
    const c = candles[i].close;
    const trendOkBar = useEma200
      ? Boolean(eFast !== null && eMid !== null && eSlow !== null && c > eFast && eFast > eMid && eMid > eSlow)
      : Boolean(eFast !== null && eMid !== null && c > eFast && eFast > eMid);

    const vAvg = vol20Arr[i];
    const volOkBar = Boolean(vAvg !== null && vAvg > 0 && (candles[i].volume ?? 0) > vAvg * volMult);

    const prevBb = i > 0 ? bbByIndex[i - 1] : null;
    const boCond = Boolean(
      sqzActive &&
        trendOkBar &&
        volOkBar &&
        bb &&
        prevBb &&
        c > bb.upper &&
        candles[i - 1].close <= prevBb.upper
    );

    if (i === n - 1) lastBreakoutCond = boCond;

    if (boCond) {
      let swingLow = Infinity;
      let swingHigh = -Infinity;
      for (let j = Math.max(0, i - fibLookback + 1); j <= i; j++) {
        if (candles[j].low < swingLow) swingLow = candles[j].low;
        if (candles[j].high > swingHigh) swingHigh = candles[j].high;
      }
      const swingRange = Math.max(swingHigh - swingLow, 0.0001);

      let low10 = Infinity;
      for (let j = Math.max(0, i - 9); j <= i; j++) {
        if (candles[j].low < low10) low10 = candles[j].low;
      }
      const stopRef = Math.max(low10, bb!.mid);

      lockedBreakout = {
        barIndex: i,
        time: candles[i].time,
        entry: c,
        stop: stopRef,
        swingLow,
        swingHigh,
        fib1272: swingLow + swingRange * 1.272,
        fib1618: swingLow + swingRange * 1.618,
        fib2000: swingLow + swingRange * 2.0,
      };
      breakoutMarkers.push({ time: candles[i].time, price: candles[i].low });
    }
  }

  const lastIdx = n - 1;
  const last = candles[lastIdx];
  const lastBb = bbByIndex[lastIdx];
  const prevBb = bbByIndex[lastIdx - 1];

  // f_bbw_percentile on last bar
  let bbwPct: number | null = null;
  if (lastBb) {
    let countBelow = 0;
    let validBars = 0;
    for (let j = Math.max(0, lastIdx - bbwLookback); j < lastIdx; j++) {
      const bPast = bbByIndex[j];
      if (bPast) {
        validBars++;
        if (bPast.width <= lastBb.width) countBelow++;
      }
    }
    if (validBars > 0) bbwPct = (countBelow * 100) / validBars;
  }

  const isSqueeze = squeezeTolFlags[lastIdx];
  let wasSqzWithin5 = false;
  for (let i = Math.max(0, lastIdx - 5); i <= lastIdx; i++) {
    if (squeezeTolFlags[i]) {
      wasSqzWithin5 = true;
      break;
    }
  }

  const bbExpUp = Boolean(
    lastBb && prevBb && last.close > lastBb.upper && lastBb.upper > prevBb.upper
  );

  // 20-day pivot high & 10-day VCP contraction low (excluding current bar)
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
  const ema50 = ema50Arr[lastIdx];
  const ema200 = ema200Arr[lastIdx];
  const vol20 = vol20Arr[lastIdx];
  const vol50 = vol50Arr[lastIdx];

  const volRatio = vol50 && vol50 > 0 ? (last.volume ?? 0) / vol50 : null;
  const volSurge = volRatio !== null && volRatio >= 1.5;

  const volRatio20 = vol20 && vol20 > 0 ? (last.volume ?? 0) / vol20 : null;
  const volOk20 = volRatio20 !== null && volRatio20 > volMult;

  const barRange = Math.max(last.high - last.low, 0.0001);
  const closePos = (last.close - last.low) / barRange;
  const strongClose = closePos >= 0.5;

  const trendOK = Boolean(
    sma50 !== null && sma200 !== null && last.close > sma50 && last.close > sma200 && sma50 > sma200
  );

  const hasEnoughForEma200 = ema200 !== null;
  const emaTrendOk = useEma200
    ? Boolean(ema20 !== null && ema50 !== null && ema200 !== null && last.close > ema20 && ema20 > ema50 && ema50 > ema200)
    : Boolean(ema20 !== null && ema50 !== null && last.close > ema20 && ema20 > ema50);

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

  // 3-Day follow-through failure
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

  // Fallback Fib if no locked historical breakout occurred
  const activeLow = vcpLastLow10;
  const activePivot = options?.sheetPivot ?? pivotHigh20;
  let fib1272: number | null = lockedBreakout?.fib1272 ?? null;
  let fib1618: number | null = lockedBreakout?.fib1618 ?? null;
  let fib2618: number | null = null;
  let retrace382: number | null = null;
  let retrace618: number | null = null;

  if (activeLow !== null && activePivot !== null && activePivot > activeLow) {
    const span = activePivot - activeLow;
    if (fib1272 === null) fib1272 = activeLow + span * 1.272;
    if (fib1618 === null) fib1618 = activeLow + span * 1.618;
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
      const b2 = bbByIndex[j];
      if (b2 && b2.width < minW) minW = b2.width;
    }
    if (minW < Infinity) bbWidthMinPct = minW * 100;
  }

  const squeezeActive = squeezeActiveArr[lastIdx];
  const vcpMonitorState: VcpMonitorState = lastBreakoutCond
    ? 'BREAKOUT'
    : squeezeActive && emaTrendOk
    ? 'SQUEEZE_READY'
    : emaTrendOk
    ? 'BULL_CONSOLIDATING'
    : 'TREND_NOT_READY';

  const barsSinceLastBreakout = lockedBreakout ? lastIdx - lockedBreakout.barIndex : null;

  return {
    latestClose: last.close,
    sma50,
    sma200,
    ema5,
    ema10,
    ema20,
    ema50,
    ema200,
    rsi14,
    bbSeries,
    ema10Series,
    ema20Series,
    ema50Series,
    ema200Series,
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
    bbwPct,
    bbwNewLow: bbwNewLowArr[lastIdx],
    squeezeActive,
    squeezeTimes,
    emaTrendOk,
    hasEnoughForEma200,
    volRatio20,
    volOk20,
    pineBreakoutCond: lastBreakoutCond,
    vcpMonitorState,
    lockedBreakout,
    barsSinceLastBreakout,
    rr1272: calcRR(lockedBreakout?.entry, lockedBreakout?.stop, lockedBreakout?.fib1272),
    rr1618: calcRR(lockedBreakout?.entry, lockedBreakout?.stop, lockedBreakout?.fib1618),
    rr2000: calcRR(lockedBreakout?.entry, lockedBreakout?.stop, lockedBreakout?.fib2000),
    breakoutMarkers,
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
