import type {
  LeftSideRule1Item,
  Rule1ComputedValuation,
  Rule1GlobalParams,
  ValuationZone,
} from '../types/warRoom';

/**
 * Phil Town Rule #1 Compounded Discounted Valuation
 * Matches Google Sheet Rule1_4M獵殺清單 formulas exactly:
 *   J = G * (1 + H)^years
 *   K = J * I
 *   L = K / (1 + MARR)^years
 *   M = L * mosDiscount
 *   N = L * aiDiscount
 */
export function computeRule1Valuation(
  item: LeftSideRule1Item,
  livePrice: number,
  globals: Rule1GlobalParams,
  itemOverride?: Partial<Pick<LeftSideRule1Item, 'normalizedEps' | 'cagr5Y' | 'fairPe'>>
): Rule1ComputedValuation {
  const epsUsed = itemOverride?.normalizedEps ?? item.normalizedEps;
  const cagrUsed = itemOverride?.cagr5Y ?? item.cagr5Y;
  const fairPeUsed = itemOverride?.fairPe ?? item.fairPe;

  const years = Math.max(1, globals.years);
  const marr = Math.max(0.01, globals.marr);
  const mosDiscount = Math.max(0.1, Math.min(1, globals.mosDiscount));
  const aiDiscount = Math.max(0.1, Math.min(1, globals.aiDiscount));

  const futureEps = epsUsed * Math.pow(1 + cagrUsed, years);
  const futureTarget = futureEps * fairPeUsed;
  const stickerPrice = futureTarget / Math.pow(1 + marr, years);
  const mosPrice = stickerPrice * mosDiscount;
  const aiBuyPrice = stickerPrice * aiDiscount;

  const safeSticker = stickerPrice > 0 ? stickerPrice : 1;
  const safeAi = aiBuyPrice > 0 ? aiBuyPrice : 1;
  const safeMos = mosPrice > 0 ? mosPrice : 1;

  const pctToSticker = (livePrice - safeSticker) / safeSticker;
  const pctToAiBuy = (livePrice - safeAi) / safeAi;
  const pctToMos = (livePrice - safeMos) / safeMos;

  let zone: ValuationZone;
  if (item.isRedFlag) {
    // Hard 4M management/internal-control guardrail overrides cheapness
    zone = 'RED_FLAG';
  } else if (livePrice <= mosPrice) {
    zone = 'MOS_50';
  } else if (livePrice <= aiBuyPrice) {
    zone = 'AI_70';
  } else if (livePrice <= stickerPrice) {
    zone = 'BELOW_STICKER';
  } else if (pctToSticker <= 0.15) {
    zone = 'NEAR_FAIR';
  } else {
    zone = 'OVERVALUED';
  }

  return {
    epsUsed,
    cagrUsed,
    fairPeUsed,
    futureEps,
    futureTarget,
    stickerPrice,
    mosPrice,
    aiBuyPrice,
    pctToSticker,
    pctToAiBuy,
    pctToMos,
    zone,
  };
}
