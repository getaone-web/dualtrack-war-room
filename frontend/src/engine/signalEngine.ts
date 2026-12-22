import type {
  ActionBucket,
  BottleneckWatchItem,
  HoldingRecord,
  LeftSideRule1Item,
  LiveQuote,
  MarketRegime,
  MarketType,
  PortfolioExposureSummary,
  RightSideAlertItem,
  RightSidePoolItem,
  Rule1ComputedValuation,
  Rule1GlobalParams,
  UnifiedStockSignal,
  VcpFourWeekEntry,
  WarRoomSnapshot,
} from '../types/warRoom';
import { enrichBottleneckItem, isPlaceholderSymbol } from './bottleneckEngine';
import { computeRule1Valuation } from './valuationEngine';

export function getHoldingStats(holding: HoldingRecord | undefined): {
  shares: number;
  avgCost: number | null;
  completedBatches: number;
  completedPct: number;
} {
  if (!holding) {
    return { shares: 0, avgCost: null, completedBatches: 0, completedPct: 0 };
  }

  if (holding.track === 'right_swing') {
    const shares = holding.rightShares ?? 0;
    const avgCost = holding.rightAvgCost ?? null;
    return {
      shares,
      avgCost: shares > 0 ? avgCost : null,
      completedBatches: shares > 0 ? 1 : 0,
      completedPct: shares > 0 ? 100 : 0,
    };
  }

  let totalShares = 0;
  let totalCost = 0;
  let completedPct = 0;
  const batchesDone = new Set<number>();

  for (const t of holding.tranches) {
    if (t.shares > 0 && t.price > 0) {
      totalShares += t.shares;
      totalCost += t.shares * t.price;
      if (!batchesDone.has(t.batch)) {
        batchesDone.add(t.batch);
        completedPct += t.targetWeightPct;
      }
    }
  }

  return {
    shares: totalShares,
    avgCost: totalShares > 0 ? totalCost / totalShares : null,
    completedBatches: batchesDone.size,
    completedPct: Math.min(100, completedPct),
  };
}

export function evaluatePortfolioExposure(
  holdings: HoldingRecord[],
  quotes: Record<string, LiveQuote>,
  snapshot: WarRoomSnapshot,
  totalCapitalTwd: number,
  usdTwdRate: number,
  regime: MarketRegime
): PortfolioExposureSummary {
  const priceFallback = new Map<string, number>();
  for (const a of snapshot.rightAlerts) priceFallback.set(a.symbol, a.snapshotPrice);
  for (const l of snapshot.leftRule1) priceFallback.set(l.symbol, l.snapshotPrice);
  for (const p of snapshot.rightPool) {
    if (p.snapshotPrice && !priceFallback.has(p.symbol)) {
      priceFallback.set(p.symbol, p.snapshotPrice);
    }
  }

  let rightExposureTwd = 0;
  let leftExposureTwd = 0;

  for (const h of holdings) {
    const stats = getHoldingStats(h);
    if (stats.shares <= 0) continue;
    const livePrice = quotes[h.symbol]?.price ?? priceFallback.get(h.symbol) ?? stats.avgCost ?? 0;
    const mvOriginal = stats.shares * livePrice;
    const mvTwd = h.market === 'US' ? mvOriginal * usdTwdRate : mvOriginal;
    if (h.track === 'right_swing') {
      rightExposureTwd += mvTwd;
    } else {
      leftExposureTwd += mvTwd;
    }
  }

  const totalMarketValueTwd = rightExposureTwd + leftExposureTwd;
  const safeCap = totalCapitalTwd > 0 ? totalCapitalTwd : 1;
  const totalExposurePct = (totalMarketValueTwd / safeCap) * 100;
  const rightExposurePct = (rightExposureTwd / safeCap) * 100;
  const leftExposurePct = (leftExposureTwd / safeCap) * 100;

  return {
    totalCapitalTwd,
    usdTwdRate,
    totalMarketValueTwd,
    rightExposureTwd,
    leftExposureTwd,
    totalExposurePct,
    rightExposurePct,
    leftExposurePct,
    regimeCapMin: regime.exposureCapMin,
    regimeCapMax: regime.exposureCapMax,
    remainingToCapPct: regime.exposureCapMax - totalExposurePct,
    isOverExposed: totalExposurePct > regime.exposureCapMax,
  };
}

export function evaluateAllSignals(
  snapshot: WarRoomSnapshot,
  quotes: Record<string, LiveQuote>,
  holdings: HoldingRecord[],
  rule1Globals: Rule1GlobalParams,
  rule1StockOverrides: Record<string, Partial<Pick<LeftSideRule1Item, 'normalizedEps' | 'cagr5Y' | 'fairPe'>>>,
  exposureSummary: PortfolioExposureSummary
): UnifiedStockSignal[] {
  const regime = snapshot.marketRegimeHistory[0];
  const isRedLight = regime?.light === 'RED';

  const poolMap = new Map<string, RightSidePoolItem>();
  for (const p of snapshot.rightPool) poolMap.set(p.symbol, p);

  const alertMap = new Map<string, RightSideAlertItem>();
  for (const a of snapshot.rightAlerts) alertMap.set(a.symbol, a);

  const vcp4wMap = new Map<string, VcpFourWeekEntry>();
  for (const v of snapshot.vcpFourWeek) vcp4wMap.set(v.symbol, v);

  const leftMap = new Map<string, LeftSideRule1Item>();
  for (const l of snapshot.leftRule1) leftMap.set(l.symbol, l);

  const bottleneckMap = new Map<string, BottleneckWatchItem>();
  for (const b of snapshot.bottleneckItems ?? []) {
    if (!isPlaceholderSymbol(b.symbol)) {
      bottleneckMap.set(b.symbol, enrichBottleneckItem(b));
    }
  }

  const holdingMap = new Map<string, HoldingRecord>();
  for (const h of holdings) holdingMap.set(h.symbol, h);

  const allSymbols = new Set<string>([
    ...poolMap.keys(),
    ...alertMap.keys(),
    ...vcp4wMap.keys(),
    ...leftMap.keys(),
    ...bottleneckMap.keys(),
    ...holdingMap.keys(),
  ]);

  const results: UnifiedStockSignal[] = [];

  for (const symbol of allSymbols) {
    const rightPool = poolMap.get(symbol);
    const rightAlert = alertMap.get(symbol);
    const vcp4w = vcp4wMap.get(symbol);
    const leftRule1 = leftMap.get(symbol);
    const bottleneck = bottleneckMap.get(symbol);
    const holding = holdingMap.get(symbol);

    const market: MarketType =
      rightAlert?.market ??
      leftRule1?.market ??
      rightPool?.market ??
      vcp4w?.market ??
      bottleneck?.market ??
      holding?.market ??
      (symbol.endsWith('.TW') ? 'TW' : 'US');

    const name =
      rightAlert?.name ??
      leftRule1?.name ??
      rightPool?.name ??
      vcp4w?.name ??
      bottleneck?.name ??
      holding?.name ??
      symbol;

    const sector =
      rightAlert?.sector ??
      rightPool?.sector ??
      vcp4w?.sector ??
      bottleneck?.catalystTag ??
      leftRule1?.tierLabel ??
      '核心觀察';

    const quote = quotes[symbol];
    const fallbackPrice =
      rightAlert?.snapshotPrice ??
      leftRule1?.snapshotPrice ??
      rightPool?.snapshotPrice ??
      0;

    const livePrice = quote?.price ?? fallbackPrice;
    const quoteSource = quote?.source ?? 'snapshot';

    const holdingStats = getHoldingStats(holding);
    const holdingShares = holdingStats.shares;
    const holdingAvgCost = holdingStats.avgCost;
    const holdingUnrealizedPct =
      holdingAvgCost && holdingAvgCost > 0 && livePrice > 0
        ? ((livePrice - holdingAvgCost) / holdingAvgCost) * 100
        : null;

    const valuation: Rule1ComputedValuation | undefined = leftRule1
      ? computeRule1Valuation(
          leftRule1,
          livePrice,
          rule1Globals,
          rule1StockOverrides[symbol]
        )
      : undefined;

    const hasRight = Boolean(rightAlert || rightPool || vcp4w);
    const hasLeft = Boolean(leftRule1);
    const isDualTrack = hasRight && hasLeft;
    const trackType: 'A' | 'B' | undefined = rightAlert
      ? rightAlert.trackType ??
        (isDualTrack || /Track\s*A|4M|護城河/i.test(rightAlert.notes) ? 'A' : 'B')
      : undefined;

    const effectiveStop =
      holding?.rightStopOverride ?? rightAlert?.stopLossPrice ?? undefined;
    const distToPivotPct =
      rightAlert && rightAlert.pivotPrice > 0 && livePrice > 0
        ? ((livePrice - rightAlert.pivotPrice) / rightAlert.pivotPrice) * 100
        : undefined;
    const distToStopPct =
      effectiveStop && effectiveStop > 0 && livePrice > 0
        ? ((livePrice - effectiveStop) / effectiveStop) * 100
        : undefined;
    const isOverExtended = Boolean(
      rightAlert && livePrice > rightAlert.maxChasePrice
    );

    const reasons: string[] = [];
    const guardrails: string[] = [];
    let bucket: ActionBucket = 'P3_WATCH';
    let priorityScore = 100;
    let headlineAction = '持續追蹤觀察';
    let redLightCapWarning = false;
    let isHeldAlert = false;

    // 1. P0: Urgent Stop-Loss / Defense (Held positions always elevate to highest priority)
    const isRightStopBreached = Boolean(
      effectiveStop && livePrice > 0 && livePrice <= effectiveStop
    );
    const isRightStopNear = Boolean(
      effectiveStop &&
        livePrice > effectiveStop &&
        livePrice <= effectiveStop * 1.02
    );
    const isHeldTrailingBroken = Boolean(
      holdingShares > 0 &&
        holding?.track === 'right_swing' &&
        rightAlert?.trailingEma20 &&
        livePrice < rightAlert.trailingEma20
    );

    if (
      (holdingShares > 0 && (isRightStopBreached || isRightStopNear || isHeldTrailingBroken)) ||
      (rightAlert && (isRightStopBreached || isRightStopNear))
    ) {
      bucket = 'P0_URGENT';
      isHeldAlert = holdingShares > 0;
      priorityScore = isHeldAlert ? 1000 : 850;
      if (isRightStopBreached) {
        headlineAction = isHeldAlert ? '已持股跌破停損｜無條件撤退' : '跌破防守停損位｜停損警戒';
        reasons.push(`現價跌破防守停損 (${effectiveStop?.toFixed(2)})`);
      } else if (isRightStopNear) {
        headlineAction = isHeldAlert ? '已持股瀕臨停損 (2%內)｜備妥撤退' : '逼近防守停損 (2%內)';
        reasons.push(`距停損 (${effectiveStop?.toFixed(2)}) 僅剩 ${distToStopPct?.toFixed(1)}%`);
      } else {
        headlineAction = '已持股跌破 20EMA 移動停利線';
        reasons.push(`現價低於 20EMA (${rightAlert?.trailingEma20.toFixed(2)})`);
      }
    }
    // 2. Hard Guardrails -> P4_BLOCKED (Must evaluate BEFORE buy buckets!)
    else if (leftRule1?.isRedFlag) {
      bucket = 'P4_BLOCKED';
      priorityScore = 320;
      headlineAction = '4M 紅旗攔截｜禁止買進';
      guardrails.push(leftRule1.redFlagReason ?? '觸發 4M 管理層／內控紅旗，強制觀望');
      if (valuation && livePrice <= valuation.mosPrice) {
        reasons.push(`雖低於 5 折 MOS (${valuation.mosPrice.toFixed(2)})，但紀律優先強制鎖單`);
      }
    } else if (rightAlert && isOverExtended) {
      bucket = 'P4_BLOCKED';
      priorityScore = 300;
      headlineAction = '超過 Pivot +5% 上限｜嚴禁追高';
      guardrails.push(`已高於追價上限 (${rightAlert.maxChasePrice.toFixed(2)})，等待量縮回測`);
    } else if (rightAlert && (!rightAlert.earningsCleared || rightAlert.hasWarning)) {
      bucket = 'P4_BLOCKED';
      priorityScore = 290;
      headlineAction = rightAlert.warningReason ?? '爆量／財報風險警示｜暫勿追進';
      guardrails.push(rightAlert.warningReason ?? '財報或爆量震盪警示，嚴守停損靜待量縮');
    } else if (
      rightPool?.statusCategory === 'watch_candidate' ||
      (vcp4w && /轉觀察/.test(vcp4w.latestStatus))
    ) {
      bucket = 'P4_BLOCKED';
      priorityScore = 250;
      headlineAction = '跌破支撐轉觀察｜剔除買進名單';
      guardrails.push(rightPool?.statusNote ?? vcp4w?.summary ?? '破線轉弱，移出右側買進清單');
    }
    // 3. P1: Left-Side 4M Sweet Spot (MOS 50% or AI 70%)
    else if (valuation && (valuation.zone === 'MOS_50' || valuation.zone === 'AI_70')) {
      bucket = 'P1_LEFT_BUY';
      isHeldAlert = holdingShares > 0 && holding?.track === 'left_334';
      priorityScore = valuation.zone === 'MOS_50' ? 780 : 720;
      if (isHeldAlert) priorityScore += 40;

      if (valuation.zone === 'MOS_50') {
        headlineAction = isHeldAlert
          ? `已達 5 折 MOS｜評估第 ${Math.min(3, holdingStats.completedBatches + 1)} 批加碼`
          : '達 5 折 MOS 黃金區｜左側試倉/加碼';
        reasons.push(`低於 5 折 MOS (${valuation.mosPrice.toFixed(2)})`);
      } else {
        headlineAction = isHeldAlert
          ? `深入 7 折 AI 甜蜜區｜評估第 ${Math.min(3, holdingStats.completedBatches + 1)} 批`
          : '達 7 折 AI 甜蜜買點｜可分批試倉';
        reasons.push(
          `低於 7 折買點 (${valuation.aiBuyPrice.toFixed(2)}) ${Math.abs(valuation.pctToAiBuy * 100).toFixed(1)}%`
        );
      }

      if (isRedLight) {
        guardrails.push(`大盤🔴紅燈期：分批建倉仍須保留現金緩衝`);
      }
    }
    // 4. P2: Right-Side Breakout / Coiling (within -2% to +5% of Pivot)
    else if (
      rightAlert &&
      distToPivotPct !== undefined &&
      distToPivotPct >= -2.5 &&
      livePrice <= rightAlert.maxChasePrice
    ) {
      bucket = 'P2_RIGHT_BREAKOUT';
      // In Red-Light regime, rank Right-Side Breakouts strictly below P0 & P1
      priorityScore = isRedLight ? 520 : 760;
      redLightCapWarning = isRedLight;

      if (distToPivotPct >= 0) {
        headlineAction = '右側突破 Pivot 買區';
        reasons.push(`已站上 Pivot (${rightAlert.pivotPrice.toFixed(2)}) +${distToPivotPct.toFixed(1)}%`);
      } else {
        headlineAction = `逼近 Pivot 突破點 (${Math.abs(distToPivotPct).toFixed(1)}% 內)`;
        reasons.push(`距 Pivot (${rightAlert.pivotPrice.toFixed(2)}) 僅 ${distToPivotPct.toFixed(1)}%`);
      }

      if (isRedLight) {
        guardrails.push(
          `🔴 紅燈限倉 ${regime.exposureCapMin}%–${regime.exposureCapMax}%（嚴控倉位）`
        );
      }
      if (exposureSummary.isOverExposed) {
        guardrails.push(
          `倉位已滿警訊：目前總曝險 ${exposureSummary.totalExposurePct.toFixed(1)}% 已超上限 ${regime.exposureCapMax}%`
        );
      }
    }
    // 5. P3: Watchlist (Near 70% AI buy, or Qualified Right-Side resting >2.5% below Pivot, or Strong Candidates)
    else {
      bucket = 'P3_WATCH';
      if (valuation && valuation.pctToAiBuy > 0 && valuation.pctToAiBuy <= 0.12) {
        priorityScore = 460;
        headlineAction = `貼近 7 折甜價 (+${(valuation.pctToAiBuy * 100).toFixed(1)}%)`;
        reasons.push(`7 折目標價 ${valuation.aiBuyPrice.toFixed(2)}，接近第 1 批試倉區`);
      } else if (rightAlert) {
        priorityScore = 430;
        headlineAction = '右側合格整理中｜靜待突破';
        reasons.push(
          `距 Pivot (${rightAlert.pivotPrice.toFixed(2)}) ${distToPivotPct?.toFixed(1) ?? '-'}%｜停損 ${rightAlert.stopLossPrice.toFixed(2)}`
        );
        if (isRedLight) {
          redLightCapWarning = true;
          guardrails.push(`🔴 紅燈限倉 ${regime.exposureCapMin}%–${regime.exposureCapMax}%`);
        }
      } else if (rightPool?.statusCategory === 'strong_candidate') {
        priorityScore = 380;
        headlineAction = '右側強勢候補觀察';
        reasons.push(rightPool.statusNote);
      } else if (valuation && valuation.zone === 'BELOW_STICKER') {
        priorityScore = 350;
        headlineAction = '低於合理價｜續等 7 折';
        reasons.push(`距 7 折 (${valuation.aiBuyPrice.toFixed(2)}) 尚有 +${(valuation.pctToAiBuy * 100).toFixed(1)}%`);
      } else if (valuation) {
        priorityScore = 200;
        headlineAction = '溢價偏高｜嚴禁左側追高';
        reasons.push(`高於合理價 +${(valuation.pctToSticker * 100).toFixed(1)}%`);
      } else if (bottleneck) {
        priorityScore = bottleneck.pool === 'ACTIVE' ? 370 : bottleneck.isExpired90d ? 220 : 140;
        if (bottleneck.pool === 'ACTIVE') {
          headlineAction = `ACTIVE 瓶頸主池 (${bottleneck.bottleneckScore}/8分)｜靜待 BBW 突破`;
        } else if (bottleneck.isExpired90d) {
          headlineAction = `⚠️ SEED 滿 ${bottleneck.daysInSeed} 天｜時間停損檢討淘汰`;
        } else if (bottleneck.pool === 'SEED') {
          headlineAction = `SEED 靜默觀察池 (${bottleneck.bottleneckScore}/8分)`;
        } else {
          headlineAction = `WATCH 瓶頸海選觀察`;
        }
        reasons.push(`${bottleneck.catalystTag}｜${bottleneck.notes}`);
      } else {
        priorityScore = 150;
        headlineAction = rightPool?.statusLabel ?? '觀察池追蹤';
        if (rightPool) reasons.push(rightPool.statusNote);
      }
    }

    if (holdingShares > 0 && holdingAvgCost) {
      reasons.unshift(
        `持倉 ${holdingShares} 股｜均價 ${holdingAvgCost.toFixed(2)} (${
          holdingUnrealizedPct !== null
            ? `${holdingUnrealizedPct >= 0 ? '+' : ''}${holdingUnrealizedPct.toFixed(1)}%`
            : '-'
        })`
      );
    }

    results.push({
      symbol,
      market,
      name,
      sector,
      livePrice,
      quoteSource,
      changePct: quote?.changePct,
      extendedPrice: quote?.extendedPrice,
      extendedChangePct: quote?.extendedChangePct,
      isDualTrack,
      trackType,
      rightPool,
      rightAlert,
      vcp4w,
      leftRule1,
      bottleneck,
      valuation,
      holding,
      holdingShares,
      holdingAvgCost,
      holdingUnrealizedPct,
      bucket,
      priorityScore,
      headlineAction,
      reasons,
      guardrails,
      redLightCapWarning,
      isHeldAlert,
      distToPivotPct,
      distToStopPct,
      isOverExtended,
    });
  }

  return results.sort((a, b) => b.priorityScore - a.priorityScore);
}

export interface SectorConcentrationItem {
  sector: string;
  count: number;
  symbols: string[];
  exceedsCap: boolean;
}

/**
 * Checks whether any single sub-sector exceeds the 2-stock concentration cap.
 */
export function computeSectorConcentration(
  alerts: RightSideAlertItem[]
): SectorConcentrationItem[] {
  const map = new Map<string, string[]>();
  for (const a of alerts) {
    const rawSector = (a.sector ?? '未分類').split('/')[0].trim();
    const list = map.get(rawSector) ?? [];
    list.push(a.symbol);
    map.set(rawSector, list);
  }
  return [...map.entries()]
    .map(([sector, symbols]) => ({
      sector,
      count: symbols.length,
      symbols,
      exceedsCap: symbols.length > 2,
    }))
    .sort((a, b) => b.count - a.count);
}
