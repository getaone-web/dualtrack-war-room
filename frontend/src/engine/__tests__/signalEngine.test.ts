import { describe, expect, it } from 'vitest';
import { INITIAL_SNAPSHOT } from '../../data/initialSnapshot';
import type { HoldingRecord, LiveQuote } from '../../types/warRoom';
import { evaluateAllSignals, evaluatePortfolioExposure } from '../signalEngine';

describe('signalEngine - DualTrack Guardrails', () => {
  const regime = INITIAL_SNAPSHOT.marketRegimeHistory[0];

  it('blocks NVDA in P4_BLOCKED despite price being below 50% MOS', () => {
    const exposure = evaluatePortfolioExposure([], {}, INITIAL_SNAPSHOT, 3_000_000, 32.5, regime);
    const signals = evaluateAllSignals(
      INITIAL_SNAPSHOT,
      {},
      [],
      INITIAL_SNAPSHOT.rule1Globals,
      {},
      exposure
    );

    const nvda = signals.find((s) => s.symbol === 'NVDA')!;
    expect(nvda.bucket).toBe('P4_BLOCKED');
    expect(nvda.valuation?.zone).toBe('RED_FLAG');

    const avgo = signals.find((s) => s.symbol === 'AVGO')!;
    expect(avgo.bucket).toBe('P1_LEFT_BUY');
  });

  it('applies red-light cap warning on right-side breakouts and blocks > +5% chase', () => {
    const quotes: Record<string, LiveQuote> = {
      V: {
        symbol: 'V',
        price: 443.0, // above pivot 441.5, within 463.58
        updatedAt: '2026-12-15T00:00:00Z',
        source: 'cnbc',
      },
      MA: {
        symbol: 'MA',
        price: 730.0, // above maxChasePrice 716.31
        updatedAt: '2026-12-15T00:00:00Z',
        source: 'cnbc',
      },
    };

    const exposure = evaluatePortfolioExposure([], quotes, INITIAL_SNAPSHOT, 3_000_000, 32.5, regime);
    const signals = evaluateAllSignals(
      INITIAL_SNAPSHOT,
      quotes,
      [],
      INITIAL_SNAPSHOT.rule1Globals,
      {},
      exposure
    );

    const visa = signals.find((s) => s.symbol === 'V')!;
    expect(visa.bucket).toBe('P2_RIGHT_BREAKOUT');
    expect(visa.redLightCapWarning).toBe(true);

    const avgo = signals.find((s) => s.symbol === 'AVGO')!;
    expect(avgo.priorityScore).toBeGreaterThan(visa.priorityScore);

    const ma = signals.find((s) => s.symbol === 'MA')!;
    expect(ma.bucket).toBe('P4_BLOCKED');
    expect(ma.isOverExtended).toBe(true);
  });

  it('elevates held position breaching stop-loss to P0_URGENT and flags over-exposure', () => {
    const holdings: HoldingRecord[] = [
      {
        symbol: '3045.TW',
        market: 'TW',
        name: '台灣大',
        track: 'right_swing',
        targetBudgetCurrency: 'TWD',
        targetBudgetAmount: 700_000,
        tranches: [],
        rightShares: 6000,
        rightAvgCost: 128,
        updatedAt: '2026-12-15T00:00:00Z',
      },
    ];
    const quotes: Record<string, LiveQuote> = {
      '3045.TW': {
        symbol: '3045.TW',
        price: 120.0, // below stopLossPrice 121.5
        updatedAt: '2026-12-15T00:00:00Z',
        source: 'finmind',
      },
    };

    const exposure = evaluatePortfolioExposure(
      holdings,
      quotes,
      INITIAL_SNAPSHOT,
      3_000_000,
      32.5,
      regime
    );
    expect(exposure.totalExposurePct).toBeCloseTo(24, 1);
    expect(exposure.isOverExposed).toBe(true);

    const signals = evaluateAllSignals(
      INITIAL_SNAPSHOT,
      quotes,
      holdings,
      INITIAL_SNAPSHOT.rule1Globals,
      {},
      exposure
    );

    const twm = signals.find((s) => s.symbol === '3045.TW')!;
    expect(twm.bucket).toBe('P0_URGENT');
    expect(twm.isHeldAlert).toBe(true);
  });
});
