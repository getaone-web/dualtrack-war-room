import { describe, expect, it } from 'vitest';
import type { BottleneckWatchItem, CandlePoint } from '../../types/warRoom';
import {
  NON_AI_BENCHMARK_ETFS,
  calcRelativeStrengthVsBenchmark,
  computeDaysSinceDate,
  enrichBottleneckItem,
  evaluateIndustryEtfRadar,
  inferSourceEtf,
  isPlaceholderSymbol,
} from '../bottleneckEngine';

function buildLinearCandles(
  count: number,
  startPrice: number,
  dailyStep: number,
  squeezeLastBars = false
): CandlePoint[] {
  const out: CandlePoint[] = [];
  const baseMs = new Date('2025-11-01T00:00:00Z').getTime();
  for (let i = 0; i < count; i++) {
    const t = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    const close = startPrice + i * dailyStep;
    const spread = squeezeLastBars && i >= count - 15 ? 0.05 : 1.5;
    out.push({
      time: t,
      open: close - spread * 0.3,
      high: close + spread,
      low: close - spread,
      close,
      volume: i === count - 1 ? 2_500_000 : 1_000_000,
    });
  }
  return out;
}

describe('bottleneckEngine', () => {
  it('filters placeholder symbols accurately', () => {
    expect(isPlaceholderSymbol('')).toBe(true);
    expect(isPlaceholderSymbol('[範例-待填]')).toBe(true);
    expect(isPlaceholderSymbol('範例股')).toBe(true);
    expect(isPlaceholderSymbol('PWR')).toBe(false);
    expect(isPlaceholderSymbol('1519.TW')).toBe(false);
  });

  it('infers source ETF from catalystTag or notes', () => {
    expect(inferSourceEtf('電網工程與輸電瓶頸 (GRID)')).toBe('GRID');
    expect(inferSourceEtf('航太發動機與維修 (ITA)')).toBe('ITA');
    expect(inferSourceEtf('工業流體與運動控制 (PAVE)', 'PAVE代表股，工業與航太流體控制龍頭')).toBe('PAVE');
    expect(inferSourceEtf('固態電池')).toBe('OTHER');
  });

  it('computes 90-day seed time-stop and approaching warning accurately', () => {
    expect(computeDaysSinceDate('2026-09-20', '2026-12-22')).toBe(93);
    expect(computeDaysSinceDate('2026-10-01', '2026-12-22')).toBe(82);

    const baseItem: BottleneckWatchItem = {
      symbol: 'SLDP',
      name: 'Solid Power',
      market: 'US',
      catalystTag: '固態電池',
      sourceEtf: 'OTHER',
      pool: 'SEED',
      revenueYoYText: '0%',
      scores: { orderVisibility: 0, pricingPower: 0, switchingCost: 1, capitalDiscipline: 0 },
      bottleneckScore: 1,
      seedAddedDate: '2026-09-20',
      daysInSeed: 0,
      status90dLabel: '',
      isExpired90d: false,
      isApproaching90d: false,
      isEventWhitelist: false,
      notes: '事件驅動白名單',
    };

    const expired = enrichBottleneckItem(baseItem, '2026-12-22');
    expect(expired.daysInSeed).toBe(93);
    expect(expired.isExpired90d).toBe(true);
    expect(expired.isApproaching90d).toBe(false);
    expect(expired.status90dLabel).toBe('⚠️滿90天檢討淘汰');
    expect(expired.isEventWhitelist).toBe(true);

    const approaching = enrichBottleneckItem(
      { ...baseItem, symbol: 'QS', seedAddedDate: '2026-10-01' },
      '2026-12-22'
    );
    expect(approaching.daysInSeed).toBe(82);
    expect(approaching.isExpired90d).toBe(false);
    expect(approaching.isApproaching90d).toBe(true);

    const activeNotExpired = enrichBottleneckItem(
      { ...baseItem, symbol: 'PWR', pool: 'ACTIVE', seedAddedDate: '2026-01-01' },
      '2026-12-22'
    );
    expect(activeNotExpired.isExpired90d).toBe(false);
    expect(activeNotExpired.status90dLabel).toBe('現役觀察中');
  });

  it('computes RS vs SPY and classifies LEADING vs WEAK ETFs', () => {
    const spy = buildLinearCandles(240, 500, 0.1);
    const grid = buildLinearCandles(240, 100, 0.25);
    const paveWeak = buildLinearCandles(240, 100, -0.08);

    const rsOutperform = calcRelativeStrengthVsBenchmark(grid, spy);
    expect(rsOutperform.rs20DiffPct).not.toBeNull();
    expect(rsOutperform.rs20DiffPct!).toBeGreaterThan(0);

    const gridRadar = evaluateIndustryEtfRadar(NON_AI_BENCHMARK_ETFS[0], grid, spy);
    expect(gridRadar.status).toBe('LEADING');
    expect(gridRadar.emaTrendOk).toBe(true);

    const paveRadar = evaluateIndustryEtfRadar(NON_AI_BENCHMARK_ETFS[2], paveWeak, spy);
    expect(paveRadar.status).toBe('WEAK');
    expect(paveRadar.rs20VsSpy!).toBeLessThan(0);
  });
});
