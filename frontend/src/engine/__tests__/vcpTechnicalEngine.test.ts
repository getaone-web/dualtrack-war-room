import { describe, expect, it } from 'vitest';
import { INITIAL_SNAPSHOT } from '../../data/initialSnapshot';
import type { CandlePoint } from '../../types/warRoom';
import { computeSectorConcentration } from '../signalEngine';
import { analyzeVcpBollingerFib, calculatePositionSize } from '../vcpTechnicalEngine';

function buildSyntheticBreakoutCandles(mode: 'breakout' | 'squat' | 'fail3'): CandlePoint[] {
  const bars: CandlePoint[] = [];
  // 210 uptrend bars with low-volatility tight range for bars 170..209
  for (let i = 0; i < 210; i++) {
    const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    const base = 100 + i * 0.25;
    const isTight = i >= 170;
    const amp = isTight ? 0.35 : 1.8;
    const close = isTight ? 148 + ((i % 3) - 1) * 0.15 : base;
    bars.push({
      time: d,
      open: close - 0.1,
      high: close + amp,
      low: close - amp,
      close,
      volume: isTight ? 600_000 : 1_000_000,
    });
  }

  const nextDay = (offset: number) =>
    new Date(Date.UTC(2026, 0, 1 + 210 + offset)).toISOString().slice(0, 10);

  if (mode === 'breakout') {
    bars.push({
      time: nextDay(0),
      open: 148.5,
      high: 155.0,
      low: 148.2,
      close: 154.5, // strong close above 20d pivot & upper BB
      volume: 2_500_000, // >= 1.5x 50D avg
    });
  } else if (mode === 'squat') {
    bars.push({
      time: nextDay(0),
      open: 148.5,
      high: 156.0, // pierces pivot
      low: 147.0,
      close: 148.0, // long upper wick, closePos < 0.50
      volume: 2_500_000,
    });
  } else {
    // Breakout bar
    bars.push({
      time: nextDay(0),
      open: 148.5,
      high: 155.0,
      low: 148.2,
      close: 154.5,
      volume: 2_500_000,
    });
    // 2 days later heavy-volume failure below breakout midpoint (151.5)
    bars.push({
      time: nextDay(1),
      open: 154.0,
      high: 154.5,
      low: 152.0,
      close: 153.0,
      volume: 900_000,
    });
    bars.push({
      time: nextDay(2),
      open: 153.0,
      high: 153.2,
      low: 149.0,
      close: 149.5,
      volume: 1_800_000,
    });
  }
  return bars;
}

describe('vcpTechnicalEngine', () => {
  it('detects Bollinger Squeeze, upper band expansion, and breakoutSig', () => {
    const candles = buildSyntheticBreakoutCandles('breakout');
    const res = analyzeVcpBollingerFib(candles);
    expect(res).not.toBeNull();
    expect(res!.trendOK).toBe(true);
    expect(res!.wasSqzWithin5).toBe(true);
    expect(res!.bbExpUp).toBe(true);
    expect(res!.volSurge).toBe(true);
    expect(res!.strongClose).toBe(true);
    expect(res!.breakoutSig).toBe(true);
    expect(res!.fib1618).toBeGreaterThan(res!.fib1272!);
  });

  it('detects Squat warning when volume surges past pivot but closes in lower half', () => {
    const candles = buildSyntheticBreakoutCandles('squat');
    const res = analyzeVcpBollingerFib(candles);
    expect(res!.squatSig).toBe(true);
    expect(res!.breakoutSig).toBe(false);
  });

  it('detects 3-day follow-through failure when closing below breakout midpoint on heavy volume', () => {
    const candles = buildSyntheticBreakoutCandles('fail3');
    const res = analyzeVcpBollingerFib(candles);
    expect(res!.fail3Day).toBe(true);
  });

  it('computes fixed-risk position sizing and regime cap check', () => {
    const size = calculatePositionSize({
      totalCapitalTwd: 1_000_000,
      usdTwdRate: 32.5,
      market: 'TW',
      riskPct: 1.0,
      entryPrice: 100,
      stopPrice: 94,
      currentExposurePct: 10,
      regimeCapMax: 20,
    });
    expect(size.shares).toBe(1666);
    expect(size.lotsTw).toBe(1);
    expect(size.positionWeightPct).toBeCloseTo(16.66, 1);
    expect(size.exceedsRegimeCap).toBe(true);
  });

  it('evaluates sub-sector concentration cap (<= 2 per sector)', () => {
    const conc = computeSectorConcentration(INITIAL_SNAPSHOT.rightAlerts);
    expect(conc.length).toBeGreaterThan(0);
    expect(conc.every((c) => typeof c.exceedsCap === 'boolean')).toBe(true);
  });

  it('replays Pine v6 BBW Squeeze, single-bar breakout, and locks Fib targets against later bars', () => {
    const candles = buildSyntheticBreakoutCandles('breakout');
    const atBreakout = analyzeVcpBollingerFib(candles);
    expect(atBreakout).not.toBeNull();
    expect(atBreakout!.pineBreakoutCond).toBe(true);
    expect(atBreakout!.vcpMonitorState).toBe('BREAKOUT');
    expect(atBreakout!.bbwPct).not.toBeNull();
    expect(atBreakout!.lockedBreakout).not.toBeNull();
    const locked1618 = atBreakout!.lockedBreakout!.fib1618;
    expect(atBreakout!.rr1618).not.toBeNull();

    // Append 2 subsequent bars that keep closing above upper BB and making higher highs
    const next1 = new Date(Date.UTC(2026, 0, 1 + 211)).toISOString().slice(0, 10);
    const next2 = new Date(Date.UTC(2026, 0, 1 + 212)).toISOString().slice(0, 10);
    const extended: CandlePoint[] = [
      ...candles,
      { time: next1, open: 154.5, high: 160.0, low: 154.0, close: 159.0, volume: 2_600_000 },
      { time: next2, open: 159.0, high: 165.0, low: 158.0, close: 164.0, volume: 2_800_000 },
    ];
    const later = analyzeVcpBollingerFib(extended);
    // Does not re-trigger on consecutive bars, and Fib 1.618 stays locked to original breakout!
    expect(later!.pineBreakoutCond).toBe(false);
    expect(later!.barsSinceLastBreakout).toBe(2);
    expect(later!.lockedBreakout!.fib1618).toBeCloseTo(locked1618, 6);
  });
});
